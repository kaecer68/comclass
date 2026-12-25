import { useEffect, useRef } from 'react';
import { cx } from './cx.js';

/**
 * 6 碼輸入（視覺規格 §3.4）。
 * 貼上自動分散、輸入自動跳格、退格回前一格；每格有獨立 aria-label。
 */
export function CodeInput({
  length = 6,
  value,
  onChange,
  label = '旁聽碼',
  invalid = false,
  describedBy,
}: {
  length?: number;
  value: string;
  onChange: (value: string) => void;
  label?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = value.padEnd(length, ' ').slice(0, length).split('');

  useEffect(() => {
    refs.current[0]?.focus();
  }, []);

  function setAt(index: number, char: string) {
    const next = digits.map((item, i) => (i === index ? char : item === ' ' ? '' : item));
    onChange(next.join('').slice(0, length));
  }

  function handleChange(index: number, raw: string) {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setAt(index, '');
      return;
    }
    // 貼上整串：自動分散到後續格子
    if (cleaned.length > 1) {
      const chars = value.padEnd(length, ' ').split('');
      for (let offset = 0; offset < cleaned.length && index + offset < length; offset += 1) {
        chars[index + offset] = cleaned[offset] ?? ' ';
      }
      onChange(chars.join('').replace(/\s/g, '').slice(0, length));
      const nextIndex = Math.min(index + cleaned.length, length - 1);
      refs.current[nextIndex]?.focus();
      return;
    }
    setAt(index, cleaned);
    if (index < length - 1) refs.current[index + 1]?.focus();
  }

  function handleKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    // digits[index] 可能是空白格 ' '（truthy），要用 trim() 判斷是否真的有數字
    if (event.key === 'Backspace' && !digits[index]?.trim()) {
      if (index > 0) {
        event.preventDefault();
        setAt(index - 1, '');
        refs.current[index - 1]?.focus();
      }
      return;
    }
    if (event.key === 'ArrowLeft' && index > 0) {
      event.preventDefault();
      refs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowRight' && index < length - 1) {
      event.preventDefault();
      refs.current[index + 1]?.focus();
    }
  }

  return (
    <div role="group" aria-label={label} className="grid grid-cols-6 gap-2">
      {digits.map((digit, index) => (
        <input
          key={index}
          ref={(node) => {
            refs.current[index] = node;
          }}
          className={cx(
            'h-13 min-w-0 rounded-code-cell border-2 bg-surface-canvas text-center text-[22px] font-bold text-text-primary focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-accent-primary',
            invalid ? 'border-accent-warn' : 'border-border-control',
          )}
          type="text"
          inputMode="numeric"
          autoCapitalize="characters"
          autoComplete={index === 0 ? 'one-time-code' : 'off'}
          aria-label={`${label}第 ${index + 1} 碼`}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          value={digit === ' ' ? '' : digit}
          onChange={(event) => handleChange(index, event.target.value)}
          onKeyDown={(event) => handleKeyDown(index, event)}
        />
      ))}
    </div>
  );
}
