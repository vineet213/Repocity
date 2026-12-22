import { useState } from 'react';

/** `label` names what is copied: "link" gives "Copy link" and "Link copied". */
export function CopyButton({ label, text }: { label: string; text: string }) {
  const [status, setStatus] = useState<'ready' | 'copied' | 'blocked'>('ready');
  const copied = `${label.charAt(0).toUpperCase()}${label.slice(1)} copied`;
  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      setStatus('blocked');
    }
  };
  return (
    <>
      <button type="button" className="text-button" onClick={() => void copy()}>{status === 'copied' ? copied : `Copy ${label}`}</button>
      <span className="visually-hidden" role="status">{status === 'copied' && copied}</span>
      {status === 'blocked' && <p className="quiet">Your browser blocked copying. Here is the {label}: <code>{text}</code></p>}
    </>
  );
}
