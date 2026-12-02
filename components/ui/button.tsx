import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const base =  "group/button inline-flex shrink-0 items-center justify-center rounded-lg border focus-visible:ring-4 focus-visible:ring-ring/40 border-transparent bg-clip-padding text-sm font-medium whitespace-nowrap transition-all outline-none select-none focus-visible:border-ring  active:not-aria-[haspopup]:translate-y-px disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4"

let config ={
  variants: {
    variant: {
      default: "bg-primary text-primary-foreground shadow-sm hover:bg-brand-ink hover:shadow-md",
      outline: "border-border bg-background hover:border-brand hover:bg-brand-soft hover:text-brand-ink",
      secondary: "bg-secondary text-secondary-foreground hover:bg-brand-soft hover:text-brand-ink",
      ghost: "hover:bg-muted hover:text-brand-ink",
      destructive: "bg-destructive/10 text-destructive hover:bg-destructive/20",
      link: "text-brand-ink underline-offset-4 hover:underline",
    },
    size: {
      default: "h-11 gap-1.5 px-4",
      sm: "h-11 gap-1.5 px-3",
      xs: "h-11 gap-1 rounded-lg px-3",
      lg: "h-12 gap-2 px-5",
    },
  },
  defaultVariants: {
    variant: "default",
    size: "default",
  },
} as const

const buttonVariants = cva(base,config)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
