import { describe, expect, it, vi } from 'vitest';
import { collect, updateFor } from './backfill-area.mjs';

const area = { city: "Kab. Ma'arif", district: 'Coblong', province: 'Jawa Barat', label: 'x' };

describe('backfill of city and province', () => {
  it('fills only the empty columns, still only if empty when the file is applied', () => {
    expect(updateFor({ id: 'w1', city: '', district: 'Sudah Ada', province: null }, area)).toBe(
      "UPDATE tambal_ban SET city = COALESCE(NULLIF(city, ''), 'Kab. Ma''arif'), province = COALESCE(NULLIF(province, ''), 'Jawa Barat') WHERE id = 'w1';");
    expect(updateFor({ id: 'w2', city: 'A', district: 'B', province: 'C' }, area)).toBeNull();
    expect(updateFor({ id: 'w3' }, null)).toBeNull();
  });

  it('asks each rounded point once, one at a time, and stops when Nominatim refuses', async () => {
    const rows = [
      { id: 'a', lat: -6.20001, lon: 106.80001 },
      { id: 'b', lat: -6.20002, lon: 106.80002 }, // the same ~100 m
      { id: 'c', lat: -6.3, lon: 106.9 },
      { id: 'd', lat: -6.4, lon: 107 },
    ];
    const ask = vi.fn()
      .mockResolvedValueOnce(Response.json({ address: { city: 'Bandung', state: 'Jawa Barat' } }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }));
    const pause = vi.fn();
    const result = await collect(rows, { ask, pause, agent: 'test/1.0' });
    expect(ask).toHaveBeenCalledTimes(2);
    expect(pause).toHaveBeenCalledTimes(2);
    expect(ask.mock.calls[0][1].headers['User-Agent']).toBe('test/1.0');
    expect(result.statements.map(line => line.match(/id = '(\w)'/)[1])).toEqual(['a', 'b']);
    expect(result.refused).toBe(true);
  });
});
