import { Button } from "./ui";

export function paginationPages(current: number, last: number) {
  const pages = new Set([1, last, current]);
  const start = Math.max(1, Math.min(current - 1, last - 2));
  for (let page = start; page <= Math.min(last, start + 2); page++)
    pages.add(page);
  const result: (number | null)[] = [];
  for (const page of [...pages].sort((a, b) => a - b)) {
    const previous = result.at(-1);
    if (typeof previous === "number" && page > previous + 1) result.push(null);
    result.push(page);
  }
  return result;
}

export function Pagination({
  offset,
  total,
  busy = false,
  pageSize = 20,
  maxOffset = 100000,
  onPageChange,
  label = "Table pages",
}: {
  offset: number;
  total: number;
  busy?: boolean;
  pageSize?: number;
  maxOffset?: number;
  onPageChange: (offset: number) => void;
  label?: string;
}) {
  const current = Math.floor(offset / pageSize) + 1;
  const last = Math.min(
    Math.floor(maxOffset / pageSize) + 1,
    Math.max(1, Math.ceil(total / pageSize)),
  );
  return (
    <nav className="table-pagination" aria-label={label}>
      <Button
        variant="secondary"
        unavailable={busy || offset === 0}
        onClick={() => onPageChange(Math.max(0, offset - pageSize))}
      >
        Previous
      </Button>
      {paginationPages(current, last).map((page, index) =>
        page === null ? (
          <span
            className="pagination-gap"
            aria-hidden="true"
            key={"gap-" + index}
          >
            …
          </span>
        ) : (
          <Button
            key={page}
            variant="quiet"
            className="pagination-page"
            data-distant={Math.abs(page - current) > 1 || undefined}
            aria-label={"Page " + page}
            aria-current={page === current ? "page" : undefined}
            unavailable={busy}
            onClick={() => {
              if (page !== current) onPageChange((page - 1) * pageSize);
            }}
          >
            {page}
          </Button>
        ),
      )}
      <Button
        variant="secondary"
        unavailable={busy || current >= last || offset + pageSize > maxOffset}
        onClick={() => onPageChange(offset + pageSize)}
      >
        Next
      </Button>
    </nav>
  );
}
