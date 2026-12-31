import { expect, it } from 'vitest';
import { readNeed } from './params';

it('keeps the service, body part and location submitted by the website', () => {
  const params = new URLSearchParams('service=CT+scan&body=Head&location=Lagos');
  expect(readNeed(params)).toMatchObject({ type: 'CT Scan', parts: ['Head and brain'], area: 'Lagos' });
});

it('preserves multi-word areas and lets an unfiltered location stay empty', () => {
  expect(readNeed(new URLSearchParams('location=Victoria+Island')).area).toBe('Victoria Island');
  expect(readNeed(new URLSearchParams('location=All')).area).toBeUndefined();
});
