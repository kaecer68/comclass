/** 串接 className，過濾掉 false／undefined，避免到處寫三元運算。 */
export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}
