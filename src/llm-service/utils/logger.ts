type LogLevel = 'debug' | 'info' | 'warn' | 'error';

interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  requestId?: string;
  userId?: string;
  [key: string]: any;
}

class Logger {
  private logLevel: LogLevel = (process.env.LOG_LEVEL as LogLevel) || 'info';
  private log(level: LogLevel, message: string, meta?: Record<string, any>) {
    const entry: LogEntry = { timestamp: new Date().toISOString(), level, message, ...meta };
    // eslint-disable-next-line no-console
    console.log(JSON.stringify(entry));
  }
  info(message: string, meta?: Record<string, any>) { this.log('info', message, meta); }
  warn(message: string, meta?: Record<string, any>) { this.log('warn', message, meta); }
  error(message: string, meta?: Record<string, any>) { this.log('error', message, meta); }
}

export const logger = new Logger();

