/**
 * Structured logging utility for a11y audit tests
 * Provides formatted console output with timestamps and log levels
 */

export enum LogLevel {
    DEBUG = 'DEBUG',
    INFO = 'INFO',
    WARN = 'WARN',
    ERROR = 'ERROR',
}

class Logger {
    private formatTimestamp(): string {
        return new Date().toISOString();
    }

    private formatMessage(level: LogLevel, message: string, context?: string): string {
        const timestamp = this.formatTimestamp();
        const contextStr = context ? ` [${context}]` : '';
        return `${timestamp} [${level}]${contextStr}: ${message}`;
    }

    debug(message: string, context?: string): void {
        if (process.env.DEBUG || process.env.LOG_LEVEL === 'debug') {
            console.debug(this.formatMessage(LogLevel.DEBUG, message, context));
        }
    }

    info(message: string, context?: string): void {
        console.log(this.formatMessage(LogLevel.INFO, message, context));
    }

    warn(message: string, context?: string): void {
        console.warn(this.formatMessage(LogLevel.WARN, message, context));
    }

    error(message: string, context?: string): void {
        console.error(this.formatMessage(LogLevel.ERROR, message, context));
    }
}

// Export singleton instance
export const logger = new Logger();

// Export default for convenience
export default logger;
