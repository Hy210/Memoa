import { useImperativeHandle, useRef, useState, type Ref } from "react";

export interface AskHandle {
  /** 입력칸에 적는다. focus면 바로 고칠 수 있게 옮겨 간다 */
  write(text: string, focus?: boolean): void;
}
interface Props {
  ref: Ref<AskHandle>;
  placeholder: string;
  onSend(question: string): void;
}

/** 질문 입력칸. 글자를 칠 때 지난 답까지 다시 그리지 않도록 입력 중인 글을 여기서만 갖는다. */
export function AskForm({ ref, placeholder, onSend }: Props) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({
    write(next, focus) {
      setText(next);
      if (focus) field.current?.focus();
    },
  }));
  return (
    <form
      className="ask-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSend(text);
      }}
    >
      <input
        ref={field}
        aria-label="도우미에게 질문"
        autoComplete="off"
        enterKeyHint="send"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={160}
        placeholder={placeholder}
      />
      <button className="primary" disabled={!text.trim()}>
        보내기
      </button>
    </form>
  );
}
