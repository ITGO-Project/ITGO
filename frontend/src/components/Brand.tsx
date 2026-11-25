const brands = {
  payco: { label: "PAYCO", image: "payco.png" },
  "nhn-kcp": { label: "NHN KCP", image: "nhn-kcp.svg" },
  avalanche: { label: "Avalanche", image: "avalanche.svg" },
  giwa: { label: "GIWA", image: "giwa.svg" },
  dojang: { label: "Dojang", image: "dojang.png" },
  metamask: { label: "MetaMask", image: "metamask.svg" },
} as const;

export function Brand({ name }: { name: keyof typeof brands }) {
  const { label, image } = brands[name];
  const wordmark = name === "payco" || name === "nhn-kcp";
  return (
    <span className={"provider-brand brand-" + name}>
      <img src={"/brands/" + image} alt={wordmark ? label : ""} />
      {!wordmark && label}
    </span>
  );
}
