import { BadRequestException } from '@nestjs/common';

// Lo que llega del navegador para guardar un formato, revisado y recortado:
// solo los parámetros que entienden los informes, con valores cortos y
// simples (ej. 'apellido', 'total-desc', 'lider,puesto,mesa').
const PARAMS = [
  'orden',
  'orden2',
  'grupos',
  'lugares',
  'personas',
  'agrupar',
  'tipo',
  'vista',
  'quienes',
  'mes',
];
const PARAM_VALUE = /^[a-z0-9,-]{1,120}$/;
const PAPERS = ['carta', 'oficio'];
const ORIENTATIONS = ['landscape', 'portrait'];
const SIZES = ['compacta', 'normal', 'grande'];

export interface ReportFormatInput {
  name: string;
  reportSlug: string;
  params: Record<string, string>;
  output: {
    key: string;
    options: {
      page: Record<string, string>;
      columns: { hidden: string[]; order: string[] };
    };
  } | null;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function cleanColumns(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      (c): c is string =>
        typeof c === 'string' && c.trim().length > 0 && c.length <= 80,
    )
    .slice(0, 80);
}

function cleanOutput(output: unknown): ReportFormatInput['output'] {
  if (
    !isObject(output) ||
    typeof output.key !== 'string' ||
    !/^export_options:[a-z0-9]{1,20}$/.test(output.key)
  )
    return null;
  const options = isObject(output.options) ? output.options : {};
  const page = isObject(options.page) ? options.page : {};
  const columns = isObject(options.columns) ? options.columns : {};
  return {
    key: output.key,
    options: {
      page: {
        paper: PAPERS.includes(page.paper as string)
          ? (page.paper as string)
          : 'carta',
        orientation: ORIENTATIONS.includes(page.orientation as string)
          ? (page.orientation as string)
          : 'landscape',
        size: SIZES.includes(page.size as string)
          ? (page.size as string)
          : 'normal',
      },
      columns: {
        hidden: cleanColumns(columns.hidden),
        order: cleanColumns(columns.order),
      },
    },
  };
}

export function cleanReportFormat(body: unknown): ReportFormatInput {
  const data = isObject(body) ? body : {};
  const name =
    typeof data.name === 'string' ? data.name.replace(/\s+/g, ' ').trim() : '';
  if (name.length < 2 || name.length > 80)
    throw new BadRequestException(
      'El nombre del formato debe tener entre 2 y 80 letras',
    );
  const reportSlug = typeof data.reportSlug === 'string' ? data.reportSlug : '';
  if (!/^[a-z][a-z-]{1,40}$/.test(reportSlug))
    throw new BadRequestException('Informe no válido');
  const raw = isObject(data.params) ? data.params : {};
  const params = Object.fromEntries(
    PARAMS.filter(
      (k) => typeof raw[k] === 'string' && PARAM_VALUE.test(raw[k] as string),
    ).map((k) => [k, raw[k] as string]),
  );
  return { name, reportSlug, params, output: cleanOutput(data.output) };
}
