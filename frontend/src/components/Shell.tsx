"use client";
import { useEffect, useId, useRef } from "react";
import { ArrowLeft, ChevronDown, MapPin, Store, X, LoaderCircle } from "lucide-react";
import Link from "next/link";
export function Header({
  action,
  back,
  merchant = false,
  wallet,
}: {
  action?: () => void;
  back?: () => void;
  merchant?: boolean;
  wallet?: React.ReactNode;
}) {
  return (
    <header className="app-header">
      <div className="header-inner">
        <div className="header-left">
          {back ? (
            <button className="icon" aria-label="뒤로 가기" onClick={back}>
              <ArrowLeft size={21} />
            </button>
          ) : (
            <Link className="brand" href="/" aria-label="잇고 홈">
              <img src="/assets/logo.png" alt="ITGO" width={90} height={26} />
            </Link>
          )}
          {merchant && <b className="header-type">파트너 센터</b>}
        </div>
        {merchant ? (
          <Link className="head-link" href="/">
            여행자 홈
          </Link>
        ) : (
          <div className="header-actions">
            {wallet}
            {action && (
              <button className="city" onClick={action}>
                <MapPin size={14} />
                부산
                <ChevronDown size={13} />
              </button>
            )}
            <Link className="icon" href="/merchant" aria-label="가맹점 센터">
              <Store size={19} />
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const titleId = useId();
  useEffect(() => {
    const d = ref.current;
    d?.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => {
    titleRef.current?.focus({ preventScroll: true });
  }, [title]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <div className="sheet-inner">
        <div className="sheet-handle" />
        <div className="sheet-title">
          <h2 ref={titleRef} id={titleId} tabIndex={-1}>
            {title}
          </h2>
          <button aria-label="닫기" className="icon" onClick={onClose}>
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
export function Action({
  children,
  onClick,
  busy = false,
  disabled = false,
  secondary = false,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  busy?: boolean;
  disabled?: boolean;
  secondary?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      className={"action" + (secondary ? " secondary" : "")}
      type={type}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      onClick={onClick}
    >
      {busy && <LoaderCircle className="spin" size={17} />} {children}
    </button>
  );
}
export function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p role="alert" className="notice">
      {children}
    </p>
  );
}
