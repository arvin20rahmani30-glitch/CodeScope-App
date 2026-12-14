/** Entry point of the demo app: wires the services together. */
import { createUser } from './users/userService.js';
import { formatName } from './utils';
import Logger from './logger';
import * as math from './math/ops.js';
import type { User } from './users/types.js';

export function main(): void {
  const logger = new Logger('main');
  const user: User = createUser('ada', 'ada@example.com');
  logger.info(formatName(user.name));
  logger.info(String(math.add(1, 2)));
}

export async function loadMath() {
  return import('./math/ops.js');
}

main();
