/** Minimal console logger. */
export default class Logger {
  constructor(private prefix: string) {}
  info(msg: string): void {
    this.write('INFO', msg);
  }
  private write(level: string, msg: string): void {
    console.log(`[${level}] ${this.prefix}: ${msg}`);
  }
}

export class LoudLogger extends Logger {
  shout(msg: string): void {
    this.info(msg.toUpperCase());
    super.info(msg);
  }
}
