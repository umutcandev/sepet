import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Slot } from "radix-ui"

import { cn } from "@/lib/utils"

const press =
  "active:not-aria-[haspopup]:translate-y-px active:not-aria-[haspopup]:scale-[0.98] active:not-aria-[haspopup]:[--surface-ambient:transparent]"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 cursor-pointer items-center justify-center rounded-lg text-sm font-medium whitespace-nowrap outline-none select-none transition-[color,background-color,box-shadow,translate,scale,opacity] duration-150 ease-out-soft focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:[--surface-edge:var(--ring)] disabled:pointer-events-none disabled:opacity-50 aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:[--surface-edge:var(--destructive)] dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: cn(
          "surface-glossy bg-(--surface-base) text-primary-foreground [--surface-base:var(--primary)] hover:[--surface-base:var(--primary-hover)]",
          press
        ),
        outline: cn(
          "surface-raised bg-(--surface-base) [--surface-base:var(--surface-outline)] hover:[--surface-base:var(--surface-outline-hover)] aria-expanded:[--surface-base:var(--surface-outline-hover)]",
          press
        ),
        secondary: cn(
          "surface-raised bg-(--surface-base) text-secondary-foreground [--surface-base:var(--secondary)] hover:[--surface-base:var(--surface-secondary-hover)] aria-expanded:[--surface-base:var(--surface-secondary-hover)]",
          press
        ),
        destructive: cn(
          "surface-raised bg-(--surface-base) text-destructive [--surface-base:var(--surface-destructive)] hover:[--surface-base:var(--surface-destructive-hover)] focus-visible:ring-destructive/20 focus-visible:[--surface-edge:color-mix(in_oklab,var(--destructive)_45%,var(--surface-base))] dark:focus-visible:ring-destructive/40",
          press
        ),
        chip: cn(
          "surface-raised bg-(--surface-base) font-normal text-muted-foreground [--surface-base:var(--control)] hover:text-foreground",
          press
        ),
        // hover zemini saydam: bg-muted yüzeylerde de görünsün
        ghost: cn(
          "text-muted-foreground hover:bg-foreground/6 hover:text-foreground aria-expanded:bg-foreground/6 aria-expanded:text-foreground dark:hover:bg-foreground/8 dark:aria-expanded:bg-foreground/8",
          press
        ),
        link: "text-primary underline-offset-4 hover:underline",
        "link-muted":
          "font-normal text-muted-foreground underline-offset-2 hover:text-foreground hover:underline",
        nav: "justify-start text-left text-muted-foreground hover:bg-accent/60 hover:text-foreground aria-[current=page]:bg-accent aria-[current=page]:text-accent-foreground",
        item: "w-full justify-start text-left font-normal whitespace-normal hover:bg-accent hover:text-accent-foreground",
      },
      size: {
        default:
          "h-8 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),10px)] px-2 text-xs in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7 gap-1 rounded-[min(var(--radius-md),12px)] px-2.5 text-[0.8rem] in-data-[slot=button-group]:rounded-lg has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xl: "h-11 gap-2 rounded-xl px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-8",
        "icon-2xs":
          "size-4 rounded-full [&_svg:not([class*='size-'])]:size-3.5",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-lg [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-7 rounded-[min(var(--radius-md),12px)] in-data-[slot=button-group]:rounded-lg",
        "icon-lg": "size-9",
        inline: "h-auto gap-1 p-0 text-[length:inherit]",
        auto: "h-auto gap-2.5 px-2 py-1.5",
      },
      // tıklama alanını 8px açar (WCAG 2.5.8)
      hitArea: {
        true: "after:absolute after:-inset-2",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

type ButtonProps = React.ComponentProps<"button"> &
  Omit<VariantProps<typeof buttonVariants>, "variant"> & {
    variant: NonNullable<VariantProps<typeof buttonVariants>["variant"]>
    asChild?: boolean
  }

type ButtonWrapperProps = Omit<ButtonProps, "variant"> & {
  variant?: ButtonProps["variant"]
}

function Button({
  className,
  variant,
  size = "default",
  hitArea,
  asChild = false,
  type,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button"

  return (
    <Comp
      data-slot="button"
      data-variant={variant}
      data-size={size}
      type={asChild ? type : (type ?? "button")}
      className={cn(buttonVariants({ variant, size, hitArea, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants, type ButtonProps, type ButtonWrapperProps }
