export default function Button({
  variant = "primary",
  size = "md",
  children,
  onClick,
  type = "button",
  disabled = false,
  className = "",
  ...rest
}) {
  const baseClass = "btn";

  const variantClasses = {
    primary: "btn-primary",
    secondary: "btn-secondary",
    destructive: "btn-destructive",
    ghost: "btn-ghost",
    icon: "btn-icon",
  };

  const sizeClasses = {
    sm: "btn-sm",
    md: "btn-md",
    lg: "btn-lg",
  };

  const classes = `${baseClass} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`;

  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={classes}
      {...rest}
    >
      {children}
    </button>
  );
}
