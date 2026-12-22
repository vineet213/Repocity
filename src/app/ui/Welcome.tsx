import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';
import { openAddress } from '../state/loader.ts';
import { useApp } from '../state/store.ts';

/** Greets first-time visitors on the start page, with the city already standing behind it. */
export function Welcome({ canReplay }: { canReplay: boolean }) {
  const [text, setText] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const { startTour, openPanel } = useApp.getState();

  useEffect(() => {
    dialog.current?.showModal();
    // Focusing the field on a phone would bring up the keyboard over the welcome.
    if (window.matchMedia('(pointer: coarse)').matches) heading.current?.focus();
  }, []);

  const close = (): void => useApp.setState({ isIntroduced: true });
  const submit = (event: SubmitEvent): void => {
    event.preventDefault();
    const wanted = text.trim();
    if (!wanted) return;
    close();
    // A name on its own is looked up in the search box, which lists that account's repositories.
    if (!openAddress(wanted)) useApp.setState({ searchFor: wanted });
  };

  return (
    <dialog
      ref={dialog}
      className="welcome"
      aria-labelledby={`${id}-title`}
      onClose={close}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="welcome-content">
        <h2 ref={heading} id={`${id}-title`} tabIndex={-1}>See any codebase as a city</h2>
        <p>Every building is a file. Big files stand tall, and files that change often turn red. Open one to see what depends on it.</p>
        <form onSubmit={submit}>
          <label htmlFor={`${id}-name`}>Start with your own code</label>
          <div className="field-row">
            <input id={`${id}-name`} type="text" autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={200} placeholder="GitHub username" value={text} onChange={(event) => setText(event.target.value)} />
            <button type="submit" className="button button-primary">Find my repos</button>
          </div>
        </form>
        <p className="welcome-or">Or explore Express, the city behind this</p>
        <div className="button-pair">
          {canReplay && <button type="button" className="button" onClick={() => openPanel('replay')}>Watch it grow since 2009</button>}
          <button type="button" className="button" onClick={startTour}>Take the tour</button>
          <button type="button" className="text-button" onClick={close}>Just look around</button>
        </div>
      </div>
    </dialog>
  );
}
