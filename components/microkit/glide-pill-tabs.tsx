"use client";

// Glide Pill Tabs (microkit: npx shadcn@latest add @microkit/glide-pill-tabs), genérico e nas cores do Kith:
// a seleção desliza de uma opção pra outra e um destaque mais suave acompanha o ponteiro por trás delas;
// se as opções não cabem, a fileira rola de lado pra manter a escolhida à vista.

import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";

export type PillOption<K extends string> = { key: K; label: ReactNode; title?: string };

export function GlidePillTabs<K extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  options: readonly PillOption<K>[];
  value: K;
  onChange: (key: K) => void;
  ariaLabel: string;
  className?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const glideRef = useRef<HTMLSpanElement>(null);
  const placedRef = useRef(false);
  const keys = options.map((o) => o.key).join("|");

  useLayoutEffect(() => {
    const track = trackRef.current;
    const indicator = indicatorRef.current;
    if (!track || !indicator) return;

    const place = (animate: boolean) => {
      const tab = track.querySelector<HTMLElement>(`[data-key="${CSS.escape(value)}"]`);
      if (!tab) {
        delete indicator.dataset.visible;
        return;
      }
      if (!animate) indicator.style.transition = "none";
      indicator.style.transform = `translateX(${tab.offsetLeft}px)`;
      indicator.style.width = `${tab.offsetWidth}px`;
      indicator.dataset.visible = "";
      if (!animate) {
        void indicator.offsetWidth;
        indicator.style.transition = "";
      }
      // A escolhida rola pra dentro só na horizontal, então a página nunca pula.
      const left = tab.offsetLeft - 24;
      const right = tab.offsetLeft + tab.offsetWidth + 24;
      if (left < track.scrollLeft) track.scrollTo({ left, behavior: animate ? "smooth" : "auto" });
      else if (right > track.scrollLeft + track.clientWidth) {
        track.scrollTo({ left: right - track.clientWidth, behavior: animate ? "smooth" : "auto" });
      }
    };

    // A primeira posição aparece no lugar; toda mudança depois desliza.
    place(placedRef.current);
    placedRef.current = true;

    // Fonte carregando ou a fileira mudando de tamanho mexem nas abas: a pílula acompanha sem deslizar.
    let lastWidth = track.getBoundingClientRect().width;
    const observer = new ResizeObserver(() => {
      const width = track.getBoundingClientRect().width;
      if (Math.abs(width - lastWidth) < 0.5) return;
      lastWidth = width;
      place(false);
    });
    observer.observe(track);
    return () => observer.disconnect();
  }, [value, keys]);

  useEffect(() => {
    const track = trackRef.current;
    const glide = glideRef.current;
    if (!track || !glide) return;

    const controller = new AbortController();
    const { signal } = controller;
    let shown = false;

    const place = (tab: HTMLElement) => {
      const bounds = track.getBoundingClientRect();
      const rect = tab.getBoundingClientRect();
      const x = rect.left - bounds.left + track.scrollLeft - track.clientLeft;
      const y = rect.top - bounds.top + track.scrollTop - track.clientTop;
      // A primeira posição aparece com fade onde cai; deslizar de onde estava pareceria um bug.
      if (!shown) glide.style.transition = "opacity 180ms ease";
      glide.style.transform = `translate(${x}px, ${y}px)`;
      glide.style.width = `${rect.width}px`;
      glide.style.height = `${rect.height}px`;
      if (!shown) {
        void glide.offsetWidth;
        glide.style.transition = "";
        shown = true;
      }
      glide.dataset.visible = "";
    };

    const hide = () => {
      shown = false;
      delete glide.dataset.visible;
    };

    for (const type of ["pointerover", "focusin"]) {
      track.addEventListener(
        type,
        (event) => {
          const tab = event.target instanceof Element ? event.target.closest<HTMLElement>("[data-pill-tab]") : null;
          if (tab && track.contains(tab)) place(tab);
        },
        { signal },
      );
    }
    track.addEventListener("pointerleave", hide, { signal });
    track.addEventListener(
      "focusout",
      (event) => {
        const inside = event.relatedTarget instanceof Node && track.contains(event.relatedTarget);
        if (!inside && !track.matches(":hover")) hide();
      },
      { signal },
    );

    return () => controller.abort();
  }, []);

  return (
    <div
      className={`relative flex w-fit max-w-full shrink-0 gap-0.5 overflow-x-auto rounded-full border border-border-strong bg-stone-50 p-1 shadow-panel [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${className}`}
      role="tablist"
      aria-label={ariaLabel}
      ref={trackRef}
    >
      <span
        className="pointer-events-none absolute left-0 top-0 z-0 block size-0 rounded-full bg-[color-mix(in_srgb,var(--color-ink)_7%,transparent)] opacity-0 transition-[transform,width,height,opacity] duration-300 ease-[cubic-bezier(.32,.72,0,1)] data-[visible]:opacity-100 motion-reduce:transition-opacity"
        ref={glideRef}
        aria-hidden="true"
      />
      <span
        className="pointer-events-none absolute inset-y-1 left-0 z-0 block w-0 rounded-full bg-metal-700 opacity-0 transition-[transform,width,opacity] duration-[380ms] ease-[cubic-bezier(.32,.72,0,1)] data-[visible]:opacity-100 motion-reduce:transition-opacity"
        ref={indicatorRef}
        aria-hidden="true"
      />
      {options.map((option) => {
        const selected = value === option.key;
        return (
          <button
            key={option.key}
            type="button"
            role="tab"
            title={option.title}
            className="relative z-[1] m-0 flex h-[30px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border-0 bg-transparent px-[13px] font-mono text-[12.5px] leading-none text-metal-600 transition-colors duration-[280ms] ease-[cubic-bezier(.4,0,.2,1)] hover:text-ink focus-visible:outline focus-visible:outline-[1.5px] focus-visible:-outline-offset-[1.5px] focus-visible:outline-metal-600 data-[selected]:text-on-dark data-[selected]:hover:text-on-dark"
            data-pill-tab=""
            data-key={option.key}
            data-selected={selected || undefined}
            aria-selected={selected}
            onClick={() => onChange(option.key)}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
