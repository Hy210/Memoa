import { useEffect, useRef } from "react";

/** 열려 있는 동안만 그리는 모달. 닫으면 열었던 버튼으로 초점을 돌려준다. */
export function useModal() {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const opener = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (opener instanceof HTMLElement) opener.focus();
    };
  }, []);
  return dialog;
}
