import { describe, it, expect } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { cleanReportFormat } from './report-format-input.js';

// Lo que llega del navegador al guardar un formato: solo pasa lo que los
// informes entienden, con valores cortos y simples.

const base = { name: 'Planilla Día D', reportSlug: 'planillas' };

describe('cleanReportFormat', () => {
  it('guarda nombre, informe y los parámetros conocidos', () => {
    const f = cleanReportFormat({
      ...base,
      params: {
        orden: 'apellido',
        orden2: 'cedula-desc',
        vista: 'edades',
        quienes: 'equipo',
        mes: 'este-mes',
      },
    });
    expect(f).toMatchObject({
      name: 'Planilla Día D',
      reportSlug: 'planillas',
      output: null,
    });
    expect(f.params).toEqual({
      orden: 'apellido',
      orden2: 'cedula-desc',
      vista: 'edades',
      quienes: 'equipo',
      mes: 'este-mes',
    });
  });

  it('descarta parámetros desconocidos y valores raros (código, comillas, mayúsculas, muy largos)', () => {
    const f = cleanReportFormat({
      ...base,
      params: {
        orden: "x'; drop table users",
        tipo: '<script>',
        agrupar: 'LIDER',
        grupos: 'a'.repeat(121),
        otro: 'apellido',
        personas: 123,
      },
    });
    expect(f.params).toEqual({});
  });

  it('limpia espacios del nombre y exige entre 2 y 80 letras', () => {
    expect(cleanReportFormat({ ...base, name: '  Mi   formato  ' }).name).toBe(
      'Mi formato',
    );
    expect(() => cleanReportFormat({ ...base, name: 'x' })).toThrow(
      BadRequestException,
    );
    expect(() => cleanReportFormat({ ...base, name: 'x'.repeat(81) })).toThrow(
      BadRequestException,
    );
    expect(() => cleanReportFormat({ ...base, name: 42 })).toThrow(
      BadRequestException,
    );
  });

  it('rechaza un informe con nombre raro', () => {
    for (const reportSlug of [
      '',
      'Planillas',
      '../users',
      'planillas;',
      'p'.repeat(60),
      7,
    ]) {
      expect(
        () => cleanReportFormat({ ...base, reportSlug }),
        String(reportSlug),
      ).toThrow(BadRequestException);
    }
  });

  it('la salida (papel y columnas) se acota a lo que existe', () => {
    const f = cleanReportFormat({
      ...base,
      output: {
        key: 'export_options:abc123',
        options: {
          page: { paper: 'A4', orientation: 'portrait', size: 'enorme' },
          columns: { hidden: ['Teléfono', '', 5, 'x'.repeat(81)], order: 'no' },
        },
      },
    });
    expect(f.output).toEqual({
      key: 'export_options:abc123',
      options: {
        page: { paper: 'carta', orientation: 'portrait', size: 'normal' },
        columns: { hidden: ['Teléfono'], order: [] },
      },
    });
  });

  it('una llave de salida que no es de la vista previa se descarta', () => {
    expect(
      cleanReportFormat({ ...base, output: { key: 'token', options: {} } })
        .output,
    ).toBeNull();
    expect(cleanReportFormat({ ...base, output: 'x' }).output).toBeNull();
  });

  it('un cuerpo vacío o que no es objeto se rechaza sin romper', () => {
    for (const body of [null, undefined, [], 'texto']) {
      expect(() => cleanReportFormat(body)).toThrow(BadRequestException);
    }
  });
});
