type Provider = {
  isMetaMask?: boolean;
  request<T = unknown>(request: { method: string; params?: unknown[] }): Promise<T>;
  on?(event: string, listener: (accounts: string[]) => void): void;
  removeListener?(event: string, listener: (accounts: string[]) => void): void;
};
const injected = () =>
  (window as Window & { ethereum?: Provider & { providers?: Provider[] } }).ethereum;
export function metamask(): Provider | undefined {
  let found: Provider | undefined;
  const announced = (event: Event) => {
    const d = (event as CustomEvent<{ info: { rdns: string }; provider: Provider }>).detail;
    if (d?.info.rdns === "io.metamask") found = d.provider;
  };
  window.addEventListener("eip6963:announceProvider", announced);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  window.removeEventListener("eip6963:announceProvider", announced);
  const fallback = injected();
  return (
    found ||
    fallback?.providers?.find((p) => p.isMetaMask) ||
    (fallback?.isMetaMask ? fallback : undefined)
  );
}
export function needMetaMask() {
  const provider = metamask();
  if (!provider)
    throw new Error("MetaMask 앱의 브라우저에서 열거나 브라우저 확장 프로그램을 연결해 주세요.");
  return provider;
}
import { api } from "./api";
export async function signIn() {
  const provider = needMetaMask();
  const [address] = await provider.request<string[]>({ method: "eth_requestAccounts" });
  const chainId = Number(await provider.request<string>({ method: "eth_chainId" }));
  if (!address) throw new Error("연결할 지갑을 선택해 주세요.");
  const challenge = await api<{ id: string; message: string }>("/login/challenge", {
    address,
    chainId,
  });
  const encoded =
    "0x" +
    Array.from(new TextEncoder().encode(challenge.message), (v) =>
      v.toString(16).padStart(2, "0")
    ).join("");
  const signature = await provider.request<string>({
    method: "personal_sign",
    params: [encoded, address],
  });
  const session = await api<{ address: string }>("/login/verify", { id: challenge.id, signature });
  const [current] = await provider.request<string[]>({ method: "eth_accounts" });
  if (current?.toLowerCase() !== session.address.toLowerCase()) {
    await api("/login/logout", {});
    throw new Error("지갑 계정이 바뀌었어요. 사용할 지갑으로 다시 로그인해 주세요.");
  }
  return session.address;
}
export async function subscribe(
  address: string,
  intent: { chain: number; to: string; data: string; value: string }
) {
  const p = needMetaMask();
  const [current] = await p.request<string[]>({ method: "eth_accounts" });
  if (current?.toLowerCase() !== address.toLowerCase())
    throw new Error("로그인한 지갑으로 전환해 주세요.");
  const desired = "0x" + intent.chain.toString(16);
  if (Number(await p.request({ method: "eth_chainId" })) !== intent.chain) {
    try {
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: desired }] });
    } catch (e) {
      if ((e as { code?: number }).code !== 4902 || intent.chain !== 91342) throw e;
      await p.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: desired,
            chainName: "GIWA Sepolia",
            nativeCurrency: { name: "Test Ether", symbol: "ETH", decimals: 18 },
            rpcUrls: ["https://sepolia-rpc.giwa.io"],
            blockExplorerUrls: ["https://sepolia-explorer.giwa.io"],
          },
        ],
      });
      // Adding a chain and selecting it are separate wallet operations.
      await p.request({ method: "wallet_switchEthereumChain", params: [{ chainId: desired }] });
    }
  }
  if (Number(await p.request({ method: "eth_chainId" })) !== intent.chain)
    throw new Error("투자 테스트 네트워크를 확인해 주세요.");
  const transaction = {
    method: "eth_sendTransaction",
    params: [{ from: address, to: intent.to, data: intent.data, value: "0x0" }],
  };
  try {
    return await p.request<string>(transaction);
  } catch (error) {
    // 4100 means no signature was requested. A newly added network can need account consent.
    if ((error as { code?: number }).code !== 4100) throw error;
    await p.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
    const [selected] = await p.request<string[]>({ method: "eth_accounts" });
    if (selected?.toLowerCase() !== address.toLowerCase() ||
        Number(await p.request({ method: "eth_chainId" })) !== intent.chain)
      throw new Error("참여를 신청한 지갑과 네트워크를 다시 확인해 주세요.");
    return p.request<string>(transaction);
  }
}
