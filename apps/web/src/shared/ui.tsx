import { useId, type ComponentProps, type ReactNode } from "react";
import { Icon } from "./Icon";

export function RecordSummary({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: ComponentProps<typeof Icon>["name"];
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className="record-summary">
      <span className="record-symbol">
        <Icon name={icon} />
      </span>
      <div>
        <h2>{title}</h2>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

export function TableEmptyRow({
  columns,
  children,
}: {
  columns: number;
  children: ReactNode;
}) {
  return (
    <tr>
      <td className="table-empty-cell" colSpan={columns}>
        {children}
      </td>
    </tr>
  );
}

export function Button({
  variant = "primary",
  className = "",
  type = "button",
  unavailable = false,
  onClick,
  icon,
  children,
  ...props
}: Omit<ComponentProps<"button">, "disabled"> & {
  variant?: "primary" | "secondary" | "quiet" | "danger";
  unavailable?: boolean;
  icon?: ComponentProps<typeof Icon>["name"];
}) {
  return (
    <button
      {...props}
      type={type}
      className={`button button-${variant} ${className}`}
      aria-disabled={unavailable || undefined}
      onClick={(event) => {
        if (unavailable) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function RefreshButton({
  label,
  className = "",
  ...props
}: Omit<ComponentProps<typeof Button>, "children" | "icon"> & {
  label: string;
}) {
  return (
    <Button
      variant="secondary"
      {...props}
      className={`icon-button ${className}`}
      aria-label={label}
      title={label}
      icon="refresh"
    />
  );
}

export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "info" | "warning" | "danger";
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}

export function FilterActions({
  clear,
  busy = false,
}: {
  clear: () => void;
  busy?: boolean;
}) {
  return (
    <div className="filter-actions">
      <Button type="submit" unavailable={busy}>
        Apply filters
      </Button>
      <Button variant="secondary" unavailable={busy} onClick={clear}>
        Clear filters
      </Button>
    </div>
  );
}

export function SearchField({
  label,
  ...props
}: Omit<ComponentProps<"input">, "type" | "placeholder"> & {
  label: string;
  placeholder: string;
}) {
  return (
    <label className="search-field">
      <span className="visually-hidden">{label}</span>
      <Icon name="search" />
      <input type="search" {...props} />
    </label>
  );
}

export function Field({
  label,
  hint,
  "aria-describedby": describedBy,
  ...props
}: Omit<ComponentProps<"input">, "id"> & {
  label: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        {...props}
        id={id}
        aria-describedby={
          [describedBy, hint ? `${id}-hint` : undefined]
            .filter(Boolean)
            .join(" ") || undefined
        }
      />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
