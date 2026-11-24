type Props = {
  src: string;
  alt: string;
  sizes: string;
  className?: string;
  priority?: boolean;
};

export default function ProductPhoto({ src, alt, sizes, className, priority = false }: Props) {
  const base = src.replace(/\.webp$/, "");
  return (
    <img
      className={className}
      src={src}
      srcSet={base + "-160.webp 160w, " + base + "-480.webp 480w, " + src + " 1200w"}
      sizes={sizes}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      fetchPriority={priority ? "high" : "auto"}
      decoding="async"
    />
  );
}
