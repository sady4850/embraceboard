import { appendFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

type LogLevel = 'debug' | 'info' | 'warn' | 'error';

// Use process.cwd() to always resolve from project root, regardless of compilation
const LOG_DIR = join(process.cwd(), 'logs');
const LOG_FILE = join(LOG_DIR, 'canvas-server.log');

function ensureLogDir(): void {
  if (!existsSync(LOG_DIR)) {
    mkdirSync(LOG_DIR, { recursive: true });
  }
}

class Logger {
  private shouldLog(level: LogLevel): boolean {
    const levels: LogLevel[] = ['debug', 'info', 'warn', 'error'];
    const currentLevel = (process.env.LOG_LEVEL || 'info') as LogLevel;
    return levels.indexOf(level) >= levels.indexOf(currentLevel);
  }

  private write(level: LogLevel, message: string, args: any[]): void {
    ensureLogDir();
    const timestamp = new Date().toISOString();
    const formatted = `[${timestamp}] [${level.toUpperCase()}] ${message} ${args
      .map(arg => (typeof arg === 'string' ? arg : JSON.stringify(arg)))
      .join(' ')}\n`;
    appendFileSync(LOG_FILE, formatted);
  }

  debug(message: string, ...args: any[]): void {
    if (this.shouldLog('debug')) {
      this.write('debug', message, args);
    }
  }

  info(message: string, ...args: any[]): void {
    if (this.shouldLog('info')) {
      this.write('info', message, args);
    }
  }

  warn(message: string, ...args: any[]): void {
    if (this.shouldLog('warn')) {
      this.write('warn', message, args);
    }
  }

  error(message: string, ...args: any[]): void {
    if (this.shouldLog('error')) {
      this.write('error', message, args);
    }
  }
}

export const logger = new Logger();
