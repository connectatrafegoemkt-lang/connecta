import { forwardRef } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

/** Ícone do Instagram (traço, no mesmo estilo dos ícones lucide do menu). */
export const InstagramIcon = forwardRef<SVGSVGElement, LucideProps>(function InstagramIcon({ className, size = 24, strokeWidth = 2, ...rest }, ref) {
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
      {...rest}
    >
      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}) as unknown as LucideIcon;
