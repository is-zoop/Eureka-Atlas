import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[6px] text-sm font-medium transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-[var(--ea-focus-ring)] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-[var(--ea-primary)] text-[var(--ea-primary-fg)] hover:bg-[var(--ea-primary-hover)]",
        destructive: "bg-[#c53030] text-white hover:bg-[#9b2c2c]",
        outline:
          "border border-[var(--ea-border-default)] bg-white text-[var(--ea-ink-primary)] hover:border-[var(--ea-border-strong)] hover:bg-[var(--ea-bg-hover)]",
        secondary: "bg-[var(--ea-bg-muted)] text-[var(--ea-ink-primary)] hover:bg-[#e2e8f2]",
        ghost: "text-[var(--ea-ink-secondary)] hover:bg-[var(--ea-bg-hover)] hover:text-[var(--ea-ink-primary)]",
        link: "text-[var(--ea-primary)] underline-offset-4 hover:underline",
      },
      size: {
        default: "h-9 px-4 py-2",
        xs: "h-6 gap-1 rounded-[4px] px-2 text-xs",
        sm: "h-8 gap-1.5 px-3 text-xs",
        lg: "h-10 px-6",
        icon: "size-9",
        "icon-xs": "size-6 rounded-[4px]",
        "icon-sm": "size-8",
        "icon-lg": "size-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}
export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : "button";
  return <Comp className={cn(buttonVariants({ variant, size }), className)} ref={ref} {...props} />;
});
Button.displayName = "Button";
