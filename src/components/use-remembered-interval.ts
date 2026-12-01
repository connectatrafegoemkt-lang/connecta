"use client";

import { useEffect, useState } from "react";
import { parseInterval } from "@/shared/schedule";

const KEY = "connecta:rodizio-intervalo";
const EVENT = "connecta:rodizio-intervalo";

/**
 * Intervalo do rodízio (minutos) lembrado no navegador: fica o último
 * escolhido até a pessoa trocar, em todas as telas (Prospecção, chat, contatos).
 */
export function useRememberedInterval(fallback = "10"): [string, (v: string) => void] {
  const [value, setValue] = useState(fallback);
  useEffect(() => {
    const read = () => {
      try {
        const v = localStorage.getItem(KEY);
        if (v && parseInterval(v)) setValue(v);
      } catch {
        /* navegador sem armazenamento */
      }
    };
    read();
    window.addEventListener(EVENT, read);
    return () => window.removeEventListener(EVENT, read);
  }, []);
  const set = (v: string) => {
    setValue(v);
    try {
      if (parseInterval(v)) localStorage.setItem(KEY, v);
    } catch {
      /* navegador sem armazenamento */
    }
    window.dispatchEvent(new Event(EVENT));
  };
  return [value, set];
}
