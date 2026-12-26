"""Apple公式のOpenAPI定義と operations.txt から src/tools/generated/operations.ts を生成する。

使い方: python3 -I scripts/generate-tools.py <openapi.oas.json>
定義は https://developer.apple.com/sample-code/app-store-connect/app-store-connect-openapi-specification.zip
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
spec = json.load(open(sys.argv[1]))
schemas = spec["components"]["schemas"]


def resolve(node):
    while "$ref" in node:
        node = schemas[node["$ref"].split("/")[-1]]
    return node


def value_type(node):
    node = resolve(node)
    if "enum" in node:
        return {"kind": "enum", "values": node["enum"]}
    if node.get("type") == "array":
        return {"kind": "array", "items": value_type(node["items"])}
    kind = node.get("type")
    return {"kind": kind if kind in ("string", "integer", "number", "boolean") else "unknown"}


def singular(word):
    if word.endswith("ies"):
        return word[:-3] + "y"
    if word.endswith("Aliases"):
        return word[:-2]
    return word[:-1] if word.endswith("s") else word


def request_data(op):
    schema = resolve(op["requestBody"]["content"]["application/json"]["schema"])
    return schema, resolve(schema["properties"]["data"])


operations, errors, group = [], [], None
for line in (ROOT / "scripts/operations.txt").read_text().splitlines():
    if not line.strip() or line.startswith("#"):
        continue
    if line.startswith("@group "):
        group = line.split()[1]
        continue
    line, _, description = line.partition(" # ")
    if not description:
        errors.append(f"説明がありません: {line}")
    name, method, path, *flags = line.split()
    flags = flags[0] if flags else ""
    op = spec["paths"].get(path, {}).get(method.lower())
    if op is None:
        available = [m.upper() for m in spec["paths"].get(path, {}) if m != "parameters"]
        errors.append(f"{name}: {method} {path} は定義にありません {available}")
        continue
    entry = {
        "name": f"asc_{name}",
        "group": group,
        "description": description,
        "method": method,
        "path": path,
        "destructive": "d" in flags,
        "upload": "u" in flags,
    }
    if "{id}" in path:
        entry["idParam"] = singular(path.split("/")[2]) + "Id"
    if method == "GET":
        entry["query"] = sorted(
            p["name"] for p in op.get("parameters", [])
            if p["in"] == "query" and (p["name"].startswith("filter[") or p["name"] in ("include", "sort"))
        )
        entry["paged"] = any(p["name"] == "limit" for p in op.get("parameters", []))
        entry["requiredQuery"] = [p["name"] for p in op.get("parameters", []) if p["in"] == "query" and p.get("required")]
    elif "requestBody" in op:
        body, data = request_data(op)
        if "/relationships/" in path:
            many = data.get("type") == "array"
            item = resolve(data["items"]) if many else data
            entry["linkage"] = {"type": item["properties"]["type"]["enum"][0], "many": many}
        else:
            props = data["properties"]
            entry["type"] = props["type"]["enum"][0]
            entry["hasIncluded"] = "included" in body["properties"]
            attributes = resolve(props["attributes"]) if "attributes" in props else {}
            entry["attributes"] = {
                key: {**value_type(value), "required": key in attributes.get("required", [])}
                for key, value in attributes.get("properties", {}).items()
                if not resolve(value).get("deprecated")
            }
            relationships = resolve(props["relationships"]) if "relationships" in props else {}
            entry["relationships"] = {}
            for key, value in relationships.get("properties", {}).items():
                rel = resolve(resolve(value)["properties"]["data"])
                many = rel.get("type") == "array"
                item = resolve(rel["items"]) if many else rel
                entry["relationships"][key] = {
                    "type": item["properties"]["type"]["enum"][0],
                    "many": many,
                    "required": key in relationships.get("required", []),
                }
    if entry["upload"]:
        patch = spec["paths"][path + "/{id}"]["patch"]
        attributes = resolve(request_data(patch)[1]["properties"]["attributes"])["properties"]
        entry["commitChecksum"] = "sourceFileChecksum" in attributes
        entry["attributes"].pop("fileName")
        entry["attributes"].pop("fileSize")
    operations.append(entry)

if errors:
    sys.exit("\n".join(errors))

out = ROOT / "src/tools/generated/operations.ts"
out.write_text(
    "// scripts/generate-tools.py が生成する。直接編集しない。\n"
    'import type { Operation } from "../generic.js";\n\n'
    "export const operations: Operation[] = [\n"
    + "".join(f"  {json.dumps(e, ensure_ascii=False)},\n" for e in operations)
    + "];\n"
)
print(len(operations), "operations")
