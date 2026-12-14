import { Checkbox } from "@/atoms/checkbox";
import { Case } from "@/data/schema";
import { ColumnDef } from "@tanstack/react-table";
import { DataTableColumnHeader } from "./data-table-column-header";
import { Link } from "react-router-dom";
import { Badge } from "@/atoms/badge";
import { formatId } from "@/utils";
import { DataTableRowActions } from "./data-table-row-actions";

export const columns: ColumnDef<Case>[] = [
  {
    id: "select",
    header: ({ table }) => (
      <Checkbox
        checked={
          table.getIsAllPageRowsSelected() ||
          (table.getIsSomePageRowsSelected() && "indeterminate")
        }
        onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
        aria-label="Select all"
        className="translate-y-[2px]"
      />
    ),
    cell: ({ row }) => (
      <Checkbox
        checked={row.getIsSelected()}
        onCheckedChange={(value) => row.toggleSelected(!!value)}
        aria-label="Select row"
        className="translate-y-[2px]"
      />
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "id",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Case ID" />
    ),
    cell: ({ row }) => (
      <div className="w-[60px]">{formatId("CASE", row.getValue("id"))}</div>
    ),
    enableSorting: false,
    enableHiding: false,
  },
  {
    accessorKey: "CaseNumber",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Case Number" />
    ),
    cell: ({ row }) => (
      <Link
        to={`/cases/${row.original.id}`}
        className="font-medium text-blue-700 underline-offset-4 hover:underline"
      >
        {row.getValue("CaseNumber")}
      </Link>
    ),
    enableHiding: false,
  },
  {
    accessorKey: "Title",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Case Title" />
    ),
    cell: ({ row }) => (
      <div className="min-w-[150px]">
        {row.original.Title || row.original.CaseNumber}
      </div>
    ),
  },
  {
    accessorKey: "Nature",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Case Type" />
    ),
    cell: ({ row }) => {
      const value = row.original.Nature?.trim();
      return value && value.toUpperCase() !== "N/A"
        ? value
        : "Unclassified";
    },
  },
  {
    accessorKey: "CourtHouse",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Jurisdiction" />
    ),
    cell: ({ row }) => {
      const value = row.original.CourtHouse?.trim();
      return value && value.toUpperCase() !== "N/A"
        ? value
        : "Not specified";
    },
  },
  {
    accessorKey: "label",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Status" />
    ),
    cell: ({ row }) => (
      <Badge variant="outline">
        {row.original.label || "UNKNOWN"}
      </Badge>
    ),
  },
  {
    accessorKey: "FiledOn",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Created On" />
    ),
    cell: ({ row }) => (
      <span>{row.original.FiledOn || "Not specified"}</span>
    ),
    enableSorting: false,
  },
  {
    accessorKey: "Remark",
    header: ({ column }) => (
      <DataTableColumnHeader column={column} title="Description" />
    ),
    cell: ({ row }) => (
      <div
        className="max-w-[220px] truncate"
        title={row.original.Remark}
      >
        {row.original.Remark || "-"}
      </div>
    ),
  },
  {
    id: "actions",
    cell: ({ row }) => <DataTableRowActions row={row} key={row.id} />,
  },
];
