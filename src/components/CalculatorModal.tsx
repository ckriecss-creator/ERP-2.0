import React, { useCallback, useEffect, useState } from 'react';
import { Calculator, Copy, Delete, History, Trash2, X } from 'lucide-react';

interface CalculatorModalProps {
  open: boolean;
  onClose: () => void;
}

interface CalcHistoryEntry {
  expr: string;
  result: string;
}

/**
 * Safe recursive-descent mathematical expression parser (no eval / Function).
 * Supports +, -, *, /, ^, %, parentheses, pi, and functions:
 * sqrt, sin, cos, tan (degrees), log (base 10), ln.
 */
function evaluateSafeExpression(rawExpr: string): number {
  let expr = rawExpr
    .replace(/\s+/g, '')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, String(Math.PI))
    .replace(/pi/gi, String(Math.PI))
    .replace(/(^|[+\-*/(^])e(?=[+\-*/)^]|$)/g, `$1${Math.E}`);

  if (!expr) return 0;

  // Auto-close unmatched trailing parentheses (e.g., sqrt(16 -> sqrt(16))
  const openCount = (expr.match(/\(/g) || []).length;
  const closeCount = (expr.match(/\)/g) || []).length;
  if (openCount > closeCount) {
    expr += ')'.repeat(openCount - closeCount);
  }

  let pos = 0;

  const peek = () => expr[pos] || '';

  const parseExpr = (): number => {
    let val = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = expr[pos++];
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (peek() === '*' || peek() === '/') {
      const op = expr[pos++];
      const right = parsePower();
      if (op === '/' && right === 0) throw new Error('Div0');
      val = op === '*' ? val * right : val / right;
    }
    return val;
  };

  const parsePower = (): number => {
    let base = parsePostfix();
    if (peek() === '^') {
      pos++;
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  };

  const parsePostfix = (): number => {
    let val = parseUnary();
    while (peek() === '%') {
      pos++;
      val = val / 100;
    }
    return val;
  };

  const parseUnary = (): number => {
    if (peek() === '+') {
      pos++;
      return parseUnary();
    }
    if (peek() === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (peek() === '(') {
      pos++;
      const inner = parseExpr();
      if (peek() !== ')') throw new Error('Paren');
      pos++;
      return inner;
    }

    // Named function
    const fnMatch = expr.slice(pos).match(/^(sqrt|sin|cos|tan|log|ln|abs)\(/i);
    if (fnMatch) {
      const fnName = fnMatch[1].toLowerCase();
      pos += fnMatch[0].length;
      const arg = parseExpr();
      if (peek() !== ')') throw new Error('Paren');
      pos++;
      switch (fnName) {
        case 'sqrt':
          if (arg < 0) throw new Error('Domain');
          return Math.sqrt(arg);
        case 'sin':
          return Math.sin((arg * Math.PI) / 180);
        case 'cos':
          return Math.cos((arg * Math.PI) / 180);
        case 'tan':
          return Math.tan((arg * Math.PI) / 180);
        case 'log':
          if (arg <= 0) throw new Error('Domain');
          return Math.log10(arg);
        case 'ln':
          if (arg <= 0) throw new Error('Domain');
          return Math.log(arg);
        case 'abs':
          return Math.abs(arg);
        default:
          throw new Error('Fn');
      }
    }

    const start = pos;
    while ((peek() >= '0' && peek() <= '9') || peek() === '.') pos++;
    if (start === pos) throw new Error('Num');
    const num = Number(expr.slice(start, pos));
    if (!Number.isFinite(num)) throw new Error('NaN');
    return num;
  };

  const result = parseExpr();
  if (pos !== expr.length || !Number.isFinite(result)) {
    throw new Error('Invalid');
  }
  return result;
}

function formatResult(num: number): string {
  if (!Number.isFinite(num)) return 'Error';
  const rounded = Number(num.toFixed(8));
  return String(rounded);
}

const HISTORY_KEY = 'cistek_calc_history_v2';

export const CalculatorModal: React.FC<CalculatorModalProps> = ({ open, onClose }) => {
  const [display, setDisplay] = useState('');
  const [lastExpr, setLastExpr] = useState('');
  const [memory, setMemory] = useState<number>(0);
  const [mode, setMode] = useState<'basica' | 'cientifica'>('basica');
  const [showHistory, setShowHistory] = useState(false);
  const [copied, setCopied] = useState(false);
  const [marginPct, setMarginPct] = useState('30');
  const [history, setHistory] = useState<CalcHistoryEntry[]>(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      return raw ? (JSON.parse(raw) as CalcHistoryEntry[]).slice(0, 20) : [];
    } catch {
      return [];
    }
  });

  const pushHistory = useCallback((expr: string, result: string) => {
    setHistory((prev) => {
      const next = [{ expr, result }, ...prev.filter((h) => h.expr !== expr || h.result !== result)].slice(0, 20);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota
      }
      return next;
    });
  }, []);

  const currentNumber = useCallback((): number | null => {
    try {
      return evaluateSafeExpression(display || '0');
    } catch {
      return null;
    }
  }, [display]);

  const evaluateAndStore = useCallback(() => {
    if (!display.trim()) return;
    try {
      const res = evaluateSafeExpression(display);
      const formatted = formatResult(res);
      setLastExpr(display);
      pushHistory(display, formatted);
      setDisplay(formatted);
    } catch {
      setDisplay('Error');
    }
  }, [display, pushHistory]);

  const press = useCallback(
    (val: string) => {
      if (val === 'C') {
        setDisplay('');
        setLastExpr('');
      } else if (val === 'DEL') {
        setDisplay((prev) => (prev === 'Error' ? '' : prev.slice(0, -1)));
      } else if (val === '=') {
        evaluateAndStore();
      } else if (val === 'x2') {
        const n = currentNumber();
        if (n === null) return setDisplay('Error');
        const res = formatResult(n * n);
        setLastExpr(`(${display || 0})²`);
        pushHistory(`(${display || 0})²`, res);
        setDisplay(res);
      } else if (val === '1/x') {
        const n = currentNumber();
        if (n === null || n === 0) return setDisplay('Error');
        const res = formatResult(1 / n);
        setLastExpr(`1/(${display})`);
        pushHistory(`1/(${display})`, res);
        setDisplay(res);
      } else if (val === '+/-') {
        const n = currentNumber();
        if (n === null) return;
        setDisplay(formatResult(-n));
      } else if (val === '+IVA') {
        const n = currentNumber();
        if (n === null) return setDisplay('Error');
        const res = formatResult(n * 1.16);
        setLastExpr(`${n} + 16% IVA`);
        pushHistory(`${n} + 16% IVA`, res);
        setDisplay(res);
      } else if (val === '-IVA') {
        const n = currentNumber();
        if (n === null) return setDisplay('Error');
        const res = formatResult(n / 1.16);
        setLastExpr(`${n} sin IVA`);
        pushHistory(`${n} sin IVA`, res);
        setDisplay(res);
      } else if (val === 'MARGEN') {
        const n = currentNumber();
        const m = Number(marginPct);
        if (n === null || !Number.isFinite(m) || m >= 100) return setDisplay('Error');
        const res = formatResult(n * (1 + m / 100));
        setLastExpr(`${n} + ${m}% ganancia`);
        pushHistory(`${n} + ${m}% ganancia`, res);
        setDisplay(res);
      } else if (val === 'DESC') {
        const n = currentNumber();
        const m = Number(marginPct);
        if (n === null || !Number.isFinite(m) || m < 0 || m >= 100) return setDisplay('Error');
        const res = formatResult(n * (1 - m / 100));
        setLastExpr(`${n} − ${m}% desc.`);
        pushHistory(`${n} − ${m}% desc.`, res);
        setDisplay(res);
      } else if (val === 'MC') {
        setMemory(0);
      } else if (val === 'MR') {
        setDisplay((prev) => (prev === 'Error' ? formatResult(memory) : prev + formatResult(memory)));
      } else if (val === 'M+') {
        const n = currentNumber();
        if (n !== null) setMemory((m) => Number((m + n).toFixed(8)));
      } else if (val === 'M-') {
        const n = currentNumber();
        if (n !== null) setMemory((m) => Number((m - n).toFixed(8)));
      } else {
        setDisplay((prev) => (prev === 'Error' ? val : prev + val));
      }
    },
    [currentNumber, display, evaluateAndStore, marginPct, memory, pushHistory]
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (/^[0-9+\-*/().^%]$/.test(e.key)) {
        e.preventDefault();
        press(e.key);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        press('=');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        press('DEL');
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, press]);

  if (!open) return null;

  const handleCopy = async () => {
    const val = display || '0';
    try {
      await navigator.clipboard.writeText(val);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const previewVal = (() => {
    if (!display || display === 'Error') return '';
    try {
      const v = evaluateSafeExpression(display);
      const formatted = formatResult(v);
      return formatted !== display ? `= ${formatted}` : '';
    } catch {
      return '';
    }
  })();

  const basicKeys = [
    ['(', ')', '%', '÷'],
    ['7', '8', '9', '×'],
    ['4', '5', '6', '−'],
    ['1', '2', '3', '+'],
    ['+/-', '0', '.', '='],
  ];

  const scientificKeys = [
    { label: '√', val: 'sqrt(' },
    { label: 'x²', val: 'x2' },
    { label: 'xʸ', val: '^' },
    { label: '1/x', val: '1/x' },
    { label: '|x|', val: 'abs(' },
    { label: 'π', val: 'π' },
    { label: 'sin', val: 'sin(' },
    { label: 'cos', val: 'cos(' },
    { label: 'tan', val: 'tan(' },
    { label: 'log', val: 'log(' },
    { label: 'ln', val: 'ln(' },
    { label: 'e', val: 'e' },
  ];

  return (
    <div className="fixed bottom-20 right-3 z-50 w-[332px] max-w-[calc(100vw-1.5rem)] rounded-2xl border border-slate-200 bg-white/95 p-4 shadow-2xl backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95 sm:bottom-24 sm:right-6">
      {/* Header */}
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-600 text-white">
            <Calculator className="h-4 w-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-slate-900 dark:text-white">Calculadora Pro</div>
            <div className="text-[10px] text-slate-500">Teclado activo · Negocios & Ciencia</div>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title="Historial"
            onClick={() => setShowHistory((s) => !s)}
            className={`flex h-8 w-8 items-center justify-center rounded-lg transition-colors ${
              showHistory
                ? 'bg-emerald-600 text-white'
                : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200'
            }`}
          >
            <History className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Mode Switch */}
      <div className="mb-2.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-950">
        {(['basica', 'cientifica'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setMode(m)}
            className={`min-h-[30px] rounded-lg text-[11px] font-bold transition-colors ${
              mode === m
                ? 'bg-white text-emerald-600 shadow-xs dark:bg-slate-800 dark:text-emerald-400'
                : 'text-slate-500 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            {m === 'basica' ? 'Básica / Negocios' : 'Científica'}
          </button>
        ))}
      </div>

      {/* Screen */}
      <div className="mb-2.5 rounded-xl border border-slate-200 bg-slate-950 px-3 py-2.5 text-right shadow-inner dark:border-slate-700">
        <div className="flex min-h-[16px] items-center justify-between gap-2 text-[10px] text-slate-400">
          <div className="flex items-center gap-1.5">
            {memory !== 0 && (
              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono font-bold text-amber-300">
                M={formatResult(memory)}
              </span>
            )}
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex items-center gap-1 text-slate-400 hover:text-emerald-400"
              title="Copiar resultado"
            >
              <Copy className="h-3 w-3" />
              <span>{copied ? 'Copiado' : 'Copiar'}</span>
            </button>
          </div>
          <span className="truncate font-mono">{lastExpr}</span>
        </div>
        <div className="mt-1 overflow-x-auto whitespace-nowrap font-mono text-2xl font-bold text-emerald-400 tabular-nums">
          {display || '0'}
        </div>
        <div className="min-h-[16px] font-mono text-xs text-slate-400 tabular-nums">
          {previewVal}
        </div>
      </div>

      {/* Memory Row */}
      <div className="mb-2 grid grid-cols-4 gap-1">
        {['MC', 'MR', 'M+', 'M-'].map((mKey) => (
          <button
            key={mKey}
            type="button"
            onClick={() => press(mKey)}
            className="min-h-[28px] rounded-lg border border-slate-200 bg-slate-50 font-mono text-[11px] font-bold text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {mKey}
          </button>
        ))}
      </div>

      {/* Business Shortcuts */}
      <div className="mb-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => press('+IVA')}
          className="min-h-[32px] flex-1 rounded-lg bg-blue-500/15 text-[11px] font-bold text-blue-600 hover:bg-blue-500/25 dark:text-blue-400"
        >
          +16% IVA
        </button>
        <button
          type="button"
          onClick={() => press('-IVA')}
          className="min-h-[32px] flex-1 rounded-lg bg-indigo-500/15 text-[11px] font-bold text-indigo-600 hover:bg-indigo-500/25 dark:text-indigo-400"
        >
          −IVA
        </button>
        <div className="flex flex-[1.9] items-center gap-1 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-1.5">
          <input
            type="number"
            value={marginPct}
            onChange={(e) => setMarginPct(e.target.value)}
            aria-label="Porcentaje"
            className="w-8 bg-transparent text-center font-mono text-[11px] font-bold text-emerald-700 outline-none dark:text-emerald-300"
          />
          <button
            type="button"
            onClick={() => press('MARGEN')}
            title="Sumar porcentaje de ganancia"
            className="min-h-[30px] flex-1 text-[10px] font-bold text-emerald-700 hover:underline dark:text-emerald-300"
          >
            +% Gan
          </button>
          <button
            type="button"
            onClick={() => press('DESC')}
            title="Aplicar porcentaje de descuento"
            className="min-h-[30px] flex-1 text-[10px] font-bold text-rose-600 hover:underline dark:text-rose-400"
          >
            −% Desc
          </button>
        </div>
      </div>

      {/* History Drawer */}
      {showHistory ? (
        <div className="max-h-[260px] space-y-1.5 overflow-y-auto rounded-xl border border-slate-200 bg-slate-50 p-2.5 dark:border-slate-800 dark:bg-slate-950">
          <div className="flex items-center justify-between pb-1">
            <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
              Historial ({history.length})
            </span>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setHistory([]);
                  try {
                    localStorage.removeItem(HISTORY_KEY);
                  } catch {
                    // Ignore
                  }
                }}
                className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-500 hover:underline"
              >
                <Trash2 className="h-3 w-3" />
                <span>Limpiar</span>
              </button>
            )}
          </div>
          {history.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">Sin cálculos recientes.</p>
          ) : (
            history.map((h, i) => (
              <button
                key={`${h.expr}-${i}`}
                type="button"
                onClick={() => {
                  setDisplay(h.result);
                  setLastExpr(h.expr);
                  setShowHistory(false);
                }}
                className="block w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-right transition-colors hover:border-emerald-400 dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="truncate font-mono text-[10px] text-slate-500">{h.expr}</div>
                <div className="font-mono text-sm font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                  = {h.result}
                </div>
              </button>
            ))
          )}
        </div>
      ) : (
        <>
          {/* Scientific Row */}
          {mode === 'cientifica' && (
            <div className="mb-2 grid grid-cols-6 gap-1">
              {scientificKeys.map((sk) => (
                <button
                  key={sk.label}
                  type="button"
                  onClick={() => press(sk.val)}
                  className="min-h-[34px] rounded-lg bg-slate-200/70 font-mono text-xs font-semibold text-slate-800 hover:bg-slate-300/80 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {sk.label}
                </button>
              ))}
            </div>
          )}

          {/* Clear & Backspace */}
          <div className="mb-1.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => press('C')}
              className="min-h-[38px] rounded-xl bg-red-500/15 text-xs font-bold text-red-600 hover:bg-red-500/25 dark:text-red-400"
            >
              Limpiar (C)
            </button>
            <button
              type="button"
              onClick={() => press('DEL')}
              aria-label="Borrar dígito"
              className="flex min-h-[38px] items-center justify-center rounded-xl bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Delete className="h-4 w-4" />
            </button>
          </div>

          {/* Numeric Pad */}
          <div className="grid grid-cols-4 gap-1.5">
            {basicKeys.flat().map((k) => {
              const isOp = ['÷', '×', '−', '+'].includes(k);
              const isEq = k === '=';
              const isAux = ['(', ')', '%', '+/-'].includes(k);
              return (
                <button
                  key={k}
                  type="button"
                  onClick={() => press(k)}
                  className={`min-h-[42px] rounded-xl font-mono text-base font-bold transition-transform active:scale-95 ${
                    isEq
                      ? 'bg-emerald-600 text-white shadow-sm hover:bg-emerald-700'
                      : isOp
                      ? 'bg-amber-500/15 text-amber-600 hover:bg-amber-500/25 dark:text-amber-400'
                      : isAux
                      ? 'bg-slate-200/70 text-xs text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                      : 'bg-slate-100 text-slate-900 hover:bg-slate-200 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {k}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
