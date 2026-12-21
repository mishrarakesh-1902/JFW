import type { ButtonHTMLAttributes } from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

const buttonVariants = cva('button', {
  variants: {
    variant: {
      primary: '',
      secondary: 'secondary',
      ghost: 'ghost',
      danger: 'danger',
    },
    size: { default: '', small: 'small' },
  },
  defaultVariants: { variant: 'primary', size: 'default' },
})

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & { asChild?: boolean }

export function Button({
  asChild = false,
  className,
  variant,
  size,
  ...props
}: ButtonProps) {
  const Component = asChild ? Slot : 'button'
  return <Component className={buttonVariants({ variant, size, className })} {...props} />
}
export function Badge({ status }: { status: string }) {
  return (
    <span className={'badge ' + status.toLowerCase()}>
      {status.toLowerCase().replaceAll('_', ' ')}
    </span>
  )
}
