import { vi } from 'vitest';
import { parseMeasurement } from '../src';

export interface Known {
  kind: number;
  value: number;
}

function findWordTable(): Map<string, Known> {
  const get = vi.spyOn(Map.prototype, 'get');
  try {
    parseMeasurement('about 1 ft');
    return get.mock.contexts[0] as Map<string, Known>;
  } finally {
    get.mockRestore();
  }
}

export const wordTable = findWordTable();
