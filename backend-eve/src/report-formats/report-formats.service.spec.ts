import { describe, it, expect, vi } from 'vitest';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ReportFormatsService } from './report-formats.service.js';
import { cleanReportFormat } from './report-format-input.js';
import { mockRepository } from '../../test/mock-repository.js';
import { ReportFormat } from './report-format.entity.js';

describe('formatos de Informes: lo que se guarda', () => {
  it('se queda solo con los parámetros que entienden los informes', () => {
    const data = cleanReportFormat({
      name: '  Planilla   Día D ',
      reportSlug: 'planillas',
      params: {
        orden: 'puesto',
        orden2: 'apellido',
        ficha: '123',
        tipo: "x'; drop",
        informe: 'otra',
      },
      output: {
        key: 'export_options:abc123',
        options: {
          page: { paper: 'oficio', size: 'gigante' },
          columns: { hidden: ['Barrio', 5], order: [] },
        },
      },
    });
    expect(data).toEqual({
      name: 'Planilla Día D',
      reportSlug: 'planillas',
      params: { orden: 'puesto', orden2: 'apellido' },
      output: {
        key: 'export_options:abc123',
        options: {
          page: { paper: 'oficio', orientation: 'landscape', size: 'normal' },
          columns: { hidden: ['Barrio'], order: [] },
        },
      },
    });
  });

  it('nombre e informe obligatorios; una salida rara se descarta', () => {
    expect(() =>
      cleanReportFormat({ name: 'x', reportSlug: 'planillas' }),
    ).toThrow(BadRequestException);
    expect(() =>
      cleanReportFormat({ name: 'Bueno', reportSlug: '../etc' }),
    ).toThrow(BadRequestException);
    expect(
      cleanReportFormat({
        name: 'Bueno',
        reportSlug: 'directorio',
        output: { key: 'otra-cosa' },
      }).output,
    ).toBeNull();
  });
});

describe('ReportFormatsService', () => {
  function setup(rows: Partial<ReportFormat>[]) {
    const repo = mockRepository<ReportFormat>();
    vi.mocked(repo.find).mockResolvedValue(rows as ReportFormat[]);
    vi.mocked(repo.findOneBy).mockImplementation(
      async (where) =>
        (rows.find(
          (r) => r.id === (where as { id: number }).id,
        ) as ReportFormat) ?? null,
    );
    vi.mocked(repo.create).mockImplementation((d) => d as ReportFormat);
    vi.mocked(repo.save).mockImplementation(
      async (d) => ({ id: 9, ...d }) as ReportFormat,
    );
    return { service: new ReportFormatsService(repo), repo };
  }

  it('no deja dos formatos con el mismo nombre', async () => {
    const { service } = setup([{ id: 1, name: 'Día D', createdBy: 'admin' }]);
    await expect(
      service.create({ name: 'día d', reportSlug: 'planillas' }, 'sup'),
    ).rejects.toThrow(/Ya existe/);
    await expect(
      service.create({ name: 'Otro', reportSlug: 'planillas' }, 'sup'),
    ).resolves.toMatchObject({ name: 'Otro', createdBy: 'sup' });
  });

  it('lo borra quien lo creó o un Admin', async () => {
    const { service } = setup([{ id: 1, name: 'Día D', createdBy: 'ana' }]);
    await expect(
      service.remove(1, { username: 'beto', role: 'supervisor' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      service.remove(1, { username: 'ana', role: 'supervisor' }),
    ).resolves.toEqual({ deleted: true });
    await expect(
      service.remove(1, { username: 'jefe', role: 'admin' }),
    ).resolves.toEqual({ deleted: true });
  });
});
