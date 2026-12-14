function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
export const formatName = (name: string): string => capitalize(name.trim());
