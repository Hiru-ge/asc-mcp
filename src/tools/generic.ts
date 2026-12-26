/** 公式定義から生成した operations を、MCPツールとして一括登録する。 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z, type ZodTypeAny } from "zod";
import { deleteRequest, formatToolError, getCsv, getJson, sendJson, uploadAsset, type UploadOperation } from "../client.js";
import { limitField, nextUrlField } from "../schemas/common.js";
import { buildListPath } from "../services/list.js";
import type { Toolset } from "../toolsets.js";
import type { JsonApiResource } from "../types.js";
import { flattenResource, textResult } from "./shared.js";

export interface ValueType {
  kind: "string" | "integer" | "number" | "boolean" | "enum" | "array" | "unknown";
  values?: string[];
  items?: ValueType;
}

export interface Operation {
  name: string;
  group: Toolset;
  description: string;
  method: "GET" | "POST" | "PATCH" | "DELETE";
  path: string;
  destructive: boolean;
  upload: boolean;
  idParam?: string;
  query?: string[];
  requiredQuery?: string[];
  paged?: boolean;
  linkage?: { type: string; many: boolean };
  type?: string;
  attributes?: Record<string, ValueType & { required: boolean }>;
  relationships?: Record<string, { type: string; many: boolean; required: boolean }>;
  hasIncluded?: boolean;
  commitChecksum?: boolean;
}

interface Resource extends JsonApiResource<Record<string, unknown>> {
  relationships?: Record<string, { data?: unknown }>;
}

interface Response {
  data?: Resource | Resource[];
  included?: Resource[];
  links?: { next?: string };
  csv?: string;
}

type Args = Record<string, unknown>;

function toZod(value: ValueType): ZodTypeAny {
  switch (value.kind) {
    case "string":
      return z.string();
    case "integer":
      return z.number().int();
    case "number":
      return z.number();
    case "boolean":
      return z.boolean();
    case "enum":
      return z.enum(value.values as [string, ...string[]]);
    case "array":
      return z.array(toZod(value.items!));
    default:
      return z.unknown();
  }
}

const relationshipParam = (name: string, many: boolean) => `${name}${many ? "Ids" : "Id"}`;

/** リソース名をcamelCaseから単語区切りにする。 */
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();

function inputShape(op: Operation): Record<string, ZodTypeAny> {
  const shape: Record<string, ZodTypeAny> = {};
  if (op.idParam) shape[op.idParam] = z.string().min(1).describe(`The ${words(op.idParam.slice(0, -2))} ID.`);

  if (op.method === "GET") {
    if (op.paged) {
      shape.limit = limitField;
      shape.nextUrl = nextUrlField;
    }
    if (op.query?.length) {
      const query = z
        .record(z.string())
        .refine((q) => Object.keys(q).every((key) => op.query!.includes(key)), `使えるキー: ${op.query.join(", ")}`)
        .describe(`Query parameters. Allowed keys: ${op.query.join(", ")}`);
      shape.query = op.requiredQuery?.length ? query : query.optional();
    }
    return shape;
  }

  if (op.linkage) {
    const id = z.string().min(1);
    if (op.linkage.many) shape.ids = z.array(id).min(1).describe(`The ${words(op.linkage.type)} IDs.`);
    else shape.id = id.describe(`The ${words(op.linkage.type)} ID.`);
    return shape;
  }

  for (const [name, attribute] of Object.entries(op.attributes ?? {})) {
    const field = toZod(attribute);
    shape[name] = attribute.required ? field : field.optional();
  }
  for (const [name, rel] of Object.entries(op.relationships ?? {})) {
    const field = rel.many ? z.array(z.string().min(1)) : z.string().min(1);
    shape[relationshipParam(name, rel.many)] = (rel.required ? field : field.optional()).describe(`The ${words(rel.type)} ID${rel.many ? "s" : ""}.`);
  }
  if (op.hasIncluded) {
    shape.included = z
      .array(z.record(z.unknown()))
      .optional()
      .describe("JSON:API inline resources to create together (e.g. prices). Reference their temporary ids like ${id1}.");
  }
  if (op.upload) shape.filePath = z.string().min(1).describe("Absolute path of the file to upload.");
  return shape;
}

function describe(op: Operation): string {
  const lines = [op.description];
  if (op.destructive) lines.push("Changes live data, submits, grants access, or deletes. Confirm with the user first.");
  return lines.join(" ");
}

function flattenWithRelationships(resource: Resource): Record<string, unknown> {
  const linked = Object.entries(resource.relationships ?? {}).filter(([, value]) => value.data);
  return {
    ...flattenResource(resource),
    ...(linked.length ? { relationships: Object.fromEntries(linked.map(([k, v]) => [k, v.data])) } : {}),
  };
}

function formatResponse(response: Response | undefined) {
  if (!response?.data) return textResult(response ?? { success: true });
  const data = Array.isArray(response.data)
    ? { count: response.data.length, items: response.data.map(flattenWithRelationships) }
    : flattenWithRelationships(response.data);
  return textResult({
    ...data,
    ...(response.included ? { included: response.included.map(flattenWithRelationships) } : {}),
    ...(response.links?.next ? { nextUrl: response.links.next } : {}),
  });
}

function requestBody(op: Operation, id: string | undefined, args: Args, extraAttributes: Args = {}) {
  const attributes: Args = { ...extraAttributes };
  for (const name of Object.keys(op.attributes ?? {})) {
    if (args[name] !== undefined) attributes[name] = args[name];
  }
  const relationships: Args = {};
  for (const [name, rel] of Object.entries(op.relationships ?? {})) {
    const value = args[relationshipParam(name, rel.many)];
    if (value === undefined) continue;
    relationships[name] = {
      data: rel.many ? (value as string[]).map((v) => ({ type: rel.type, id: v })) : { type: rel.type, id: value },
    };
  }
  if (op.method === "PATCH" && !Object.keys(attributes).length && !Object.keys(relationships).length) {
    throw new Error("更新するフィールドを1つ以上指定してください。");
  }
  return {
    data: {
      type: op.type,
      ...(op.method === "PATCH" ? { id } : {}),
      ...(Object.keys(attributes).length ? { attributes } : {}),
      ...(Object.keys(relationships).length ? { relationships } : {}),
    },
    ...(args.included ? { included: args.included } : {}),
  };
}

/** 予約、アップロード、完了通知の3段階でファイルを登録する。 */
async function upload(op: Operation, args: Args) {
  const { readFile } = await import("node:fs/promises");
  const { basename } = await import("node:path");
  const filePath = args.filePath as string;
  const fileSize = (await readFile(filePath)).length;
  const reserved = await sendJson<Response>(
    "POST",
    op.path,
    requestBody(op, undefined, args, { fileName: basename(filePath), fileSize })
  );
  const resource = reserved!.data as Resource;
  const operations = resource.attributes?.uploadOperations as UploadOperation[] | undefined;
  if (!operations) throw new Error(`アップロード先が返されませんでした。作成されたリソースID: ${resource.id}`);
  const checksum = await uploadAsset(filePath, operations);
  return sendJson<Response>("PATCH", `${op.path}/${resource.id}`, {
    data: {
      type: op.type,
      id: resource.id,
      attributes: { uploaded: true, ...(op.commitChecksum ? { sourceFileChecksum: checksum } : {}) },
    },
  });
}

async function execute(op: Operation, args: Args): Promise<Response | undefined> {
  const id = op.idParam ? (args[op.idParam] as string) : undefined;
  const path = id ? op.path.replace("{id}", encodeURIComponent(id)) : op.path;

  if (op.method === "GET") {
    const query = {
      ...(args.query as Record<string, string> | undefined),
      ...(op.paged ? { limit: args.limit as number } : {}),
    };
    const url = buildListPath(path, query, args.nextUrl as string | undefined);
    // 発行済みコードだけはJSON:APIではなくCSVで返る
    if (path.endsWith("/values")) return { csv: await getCsv(url) };
    return getJson<Response>(url);
  }

  if (op.linkage) {
    const { type, many } = op.linkage;
    const data = many ? (args.ids as string[]).map((v) => ({ type, id: v })) : { type, id: args.id };
    if (op.method === "DELETE") await deleteRequest(path, { data });
    else await sendJson(op.method, path, { data });
    return undefined;
  }

  if (op.method === "DELETE") {
    await deleteRequest(path);
    return undefined;
  }
  if (op.upload) return upload(op, args);
  return sendJson<Response>(op.method, path, requestBody(op, id, args));
}

export function registerOperations(server: McpServer, operations: Operation[]): void {
  for (const op of operations) {
    server.registerTool(
      op.name,
      {
        title: op.name.replace(/^asc_/, "").replaceAll("_", " "),
        description: describe(op),
        inputSchema: z.object(inputShape(op)).strict(),
        annotations: {
          readOnlyHint: op.method === "GET",
          destructiveHint: op.destructive,
          idempotentHint: op.method !== "POST",
          openWorldHint: true,
        },
      },
      async (args: Args) => {
        try {
          return formatResponse(await execute(op, args));
        } catch (error) {
          return { isError: true as const, content: [{ type: "text" as const, text: formatToolError(error) }] };
        }
      }
    );
  }
}
