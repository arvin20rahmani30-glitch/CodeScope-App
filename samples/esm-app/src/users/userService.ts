import { formatName, isEmail } from '../utils/index.js';
import Logger from '../logger.js';
import type { User } from './types.js';

const logger = new Logger('users');

/** Creates a user after validating the email address. */
export function createUser(name: string, email: string): User {
  validateEmail(email);
  logger.info(`created ${formatName(name)}`);
  return { name, email };
}

function validateEmail(email: string): void {
  if (!isEmail(email)) throw new Error('invalid email');
}

/** In-memory store of users. */
export class UserRepository {
  private users: User[] = [];
  add(u: User): void {
    this.users.push(u);
    this.audit(u);
  }
  audit(u: User): void {
    logger.info(`added ${u.name}`);
  }
}

/** Notifies a target whose concrete type is not known statically. */
export function notify(target: { audit(u: User): void }, u: User): void {
  target.audit(u);
}
