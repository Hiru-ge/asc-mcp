import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { requireVendorNumber } from "../auth.js";
import { formatToolError, getGzipTsv } from "../client.js";
import { textResult } from "./shared.js";

const inputSchema = z
  .object({
    regionCode: z.string().min(2).describe("Finance report region code, e.g. 'US', 'JP', or 'ZZ' (consolidated)."),
    reportDate: z.string().regex(/^\d{4}-\d{2}$/).describe("Apple fiscal month, YYYY-MM."),
    reportType: z.enum(["FINANCIAL", "FINANCE_DETAIL"]).default("FINANCIAL").describe("FINANCE_DETAIL requires regionCode 'Z1'."),
  })
  .strict();

export function registerFinanceReportTool(server: McpServer): void {
  server.registerTool(
    "asc_get_finance_report",
    {
      title: "Get Finance Report",
      description: "Fetch a finance report for ASC_VENDOR_NUMBER. Returns the raw TSV text including summary lines.",
      inputSchema,
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
    },
    async ({ regionCode, reportDate, reportType }) => {
      try {
        const query = new URLSearchParams({
          "filter[vendorNumber]": requireVendorNumber(),
          "filter[regionCode]": regionCode,
          "filter[reportDate]": reportDate,
          "filter[reportType]": reportType,
        });
        return textResult({ tsv: await getGzipTsv(`/v1/financeReports?${query.toString()}`) });
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: formatToolError(error) }] };
      }
    }
  );
}
