import { useState, type ComponentProps } from "react";
import { Pagination } from "./Pagination";
import "./table-pagination.css";
export function TablePagination({
  pageSize,
  onPageSize,
  noun = "order",
  plural = noun + "s",
  ...props
}: ComponentProps<typeof Pagination> & {
  noun?: string;
  plural?: string;
  pageSize: number;
  onPageSize: (size: number) => void;
}) {
  const { offset, total } = props;
  return (
    <div className="table-footer-container">
      <footer className="table-footer">
        <div className="table-page-settings">
          <label className="table-page-size">
            Rows per page
            <select
              value={pageSize}
              onChange={(e) => onPageSize(Number(e.target.value))}
            >
              {[5, 10, 20].map((n) => (
                <option value={n} key={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <span aria-live="polite">
            {total && offset < total
              ? `${offset + 1}\u2013${Math.min(offset + pageSize, total)} of ${total}`
              : "0"}{" "}
            {total === 1 ? noun : plural}
          </span>
        </div>
        <Pagination {...props} pageSize={pageSize} />
      </footer>
    </div>
  );
}

export function useLocalRows(total: number, noun: string) {
  const [start, setStart] = useState(0),
    [pageSize, setPageSize] = useState(5);
  const offset = Math.min(
    start,
    Math.max(0, Math.ceil(total / pageSize) - 1) * pageSize,
  );
  return {
    rows: <T,>(items: readonly T[]) => items.slice(offset, offset + pageSize),
    footer: (
      <TablePagination
        label={noun + " pages"}
        noun={noun}
        pageSize={pageSize}
        offset={offset}
        total={total}
        onPageChange={setStart}
        onPageSize={(n) => {
          setPageSize(n);
          setStart(0);
        }}
      />
    ),
  };
}
