import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { showInvisible } from '../../core/pr/invisible.ts';
import { useIsWide } from '../lib/useMediaQuery.ts';
import { useApp } from '../state/store.ts';
import { CloseIcon } from './icons.tsx';
import { useReturnFocus } from './useReturnFocus.ts';

interface PanelProps {
  title: string;
  /** Shown smaller in front of the title, like the owner on the name plate. */
  prefix?: string;
  /** Moves focus to the heading when it changes, so keyboard and screen reader users follow along. */
  subject: string;
  /** For panels that focus one of their own fields. */
  keepsFocus?: boolean;
  tall?: boolean;
  /** Keeps its height whatever it holds, so the buttons in the footer stay under the pointer. */
  steady?: boolean;
  back?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

/** Docked at the right on wide screens, a bottom sheet on narrow ones. */
export function Panel({ title, prefix, subject, keepsFocus = false, tall = false, steady = false, back, footer, children }: PanelProps) {
  const panel = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const isWide = useIsWide();

  useReturnFocus(panel);

  useEffect(() => {
    body.current?.scrollTo(0, 0);
    const isUsingFooter = panel.current?.querySelector('.panel-footer')?.contains(document.activeElement);
    if (!keepsFocus && !isUsingFooter) heading.current?.focus({ preventScroll: true });
  }, [subject, keepsFocus]);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element) return;
    const report = (): void => {
      const covered = isWide ? { right: element.offsetWidth, bottom: 0 } : { right: 0, bottom: element.offsetHeight };
      const { insets } = useApp.getState();
      if (insets.right !== covered.right || insets.bottom !== covered.bottom) useApp.setState({ insets: covered });
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    return () => {
      observer.disconnect();
      useApp.setState({ insets: { right: 0, bottom: 0 } });
    };
  }, [isWide]);

  return (
    <section ref={panel} className={`panel ${tall ? 'panel-tall' : ''} ${steady ? 'panel-steady' : ''}`} aria-label={showInvisible(title)} data-covers-signs>
      {back}
      <header className="panel-header">
        <h2 ref={heading} tabIndex={-1}>{prefix && <span className="title-prefix">{showInvisible(prefix)}</span>}{showInvisible(title)}</h2>
        <button type="button" className="icon-button" aria-label="Close" title="Close" onClick={() => useApp.getState().closePanel()}>
          <CloseIcon />
        </button>
      </header>
      <div className="panel-body" ref={body}>{children}</div>
      {footer && <footer className="panel-footer">{footer}</footer>}
    </section>
  );
}
