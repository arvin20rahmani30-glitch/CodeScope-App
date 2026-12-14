import { formatTitle } from '@/utils/format';

export function TodoItem({ text, done, onToggle }: { text: string; done: boolean; onToggle: () => void }) {
  return <li onClick={onToggle}>{done ? '✓ ' : ''}{formatTitle(text)}</li>;
}
