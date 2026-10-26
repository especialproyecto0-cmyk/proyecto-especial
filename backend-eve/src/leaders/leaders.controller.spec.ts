import { describe, it, expect, vi } from 'vitest';
import { gunzipSync } from 'node:zlib';
import type { DataSource } from 'typeorm';
import type { Request, Response } from 'express';
import { LeadersController } from './leaders.controller.js';
import { LeadersService } from './leaders.service.js';
import type { DataVersions } from '../tenancy/data-versions.js';
import { tenantStorage } from '../tenancy/tenant-context.js';

describe('LeadersController', () => {
  it('should be defined', () => {
    const controller = new LeadersController({} as unknown as LeadersService);
    expect(controller).toBeDefined();
  });

  it('GET /leaders: la lista completa se arma una vez para todos mientras no cambie nada', async () => {
    const service = {
      findAll: vi.fn().mockResolvedValue([{ personCedula: '2001' }]),
    };
    let version = '1';
    const versions = { current: vi.fn(() => Promise.resolve(version)) };
    const controller = new LeadersController(
      service as unknown as LeadersService,
      versions as unknown as DataVersions,
    );
    const sent: Buffer[] = [];
    const res = {
      setHeader: vi.fn(),
      end: (b: Buffer) => sent.push(b),
    } as unknown as Response;
    const req = {
      headers: { 'accept-encoding': 'gzip' },
    } as unknown as Request;
    const ask = () =>
      tenantStorage.run({ campaignId: 1, dataSource: {} as DataSource }, () =>
        controller.findAll(req, res),
      );
    await Promise.all([ask(), ask()]);
    await ask();
    expect(service.findAll).toHaveBeenCalledTimes(1);
    version = '2'; // alguien cambió algo
    await ask();
    expect(service.findAll).toHaveBeenCalledTimes(2);
    expect(JSON.parse(gunzipSync(sent[0]).toString())).toEqual([
      { personCedula: '2001' },
    ]);
  });

  it('sin campaña (ej. en pruebas): responde como siempre', async () => {
    const service = { findAll: vi.fn().mockResolvedValue([]) };
    const json = vi.fn();
    await new LeadersController(service as unknown as LeadersService).findAll(
      {} as Request,
      { json } as unknown as Response,
    );
    expect(json).toHaveBeenCalledWith([]);
  });
});
