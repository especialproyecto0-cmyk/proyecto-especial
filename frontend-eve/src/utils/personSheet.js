import { CROSS_STATUS, PHOTO_STATUS, ageFrom, formatBirthDate, percent, personName, rolesOf } from './personDetail.js'
import { STATUS_LABELS, AFFILIATE_FLAG_REASON_LABEL } from './pedagogyUtils.js'
import { CALL_RESULT_LABEL } from './callUtils.js'

// La ficha de una persona para imprimir (ver personSheetPdf.js): lo mismo que
// muestra la ficha en pantalla (GET /lookup/person/:cedula), en bloques:
//   { title, fields: [[etiqueta, valor], ...] }  → datos sueltos, de a dos por renglón
//   { title, table: [{ columna: valor }, ...] }  → una lista (sus líderes, sus afiliados), con TOTAL
// Lo que no tiene dato no sale. Sin fotos o sin llamadas (campaña Edil), esas partes tampoco.

const SEX_LABELS = { F: 'Mujer', M: 'Hombre' }
const fmt = (n) => Number(n ?? 0).toLocaleString('es-CO')
const date = (value) => (value ? new Date(value).toLocaleDateString('es-CO') : '')
// Redondeado, pero sin decir 100% si falta alguno ni 0% si hay alguno
function pct(part, total) {
  const value = percent(part, total)
  return `${value === 100 && part < total ? 99 : value === 0 && part > 0 ? 1 : value}%`
}
const censusText = (part, total) => `${fmt(part)} de ${fmt(total)} (${pct(part, total)})`

function present(fields) {
  return fields.filter(([, value]) => value !== null && value !== undefined && value !== '')
}

export function personSheet(detail, { hasPhotos = true, hasCalls = true } = {}) {
  const p = detail.person
  const roles = rolesOf(detail)
  const age = ageFrom(p.birthDate)
  const blocks = []

  blocks.push({
    title: 'Datos personales',
    fields: present([
      ['Cédula', p.cedula],
      ['Celular', p.phone],
      ['Teléfono fijo', p.phone2],
      ['Email', p.email],
      ['Dirección', p.address],
      ['Barrio', p.neighborhood],
      ['Ciudad', p.municipality],
      ['Nacimiento', p.birthDate ? `${formatBirthDate(p.birthDate)}${age !== null ? ` (${age} años)` : ''}` : ''],
      ['Sexo', SEX_LABELS[String(p.sex ?? '').toUpperCase()] ?? p.sex],
    ]),
  })

  const a = detail.affiliate
  if (a) {
    const alsoLeader = !!detail.leader && a.isSelf
    const voting = present([
      ['Puesto de votación', a.votingPlace],
      ['Mesa', a.votingTable],
      ['Dirección del puesto', a.votingAddress],
      ['Localidad', a.votingLocality],
      ['Zona', a.votingZone],
      ['Municipio', a.votingMunicipality],
      ['Departamento', a.votingDepartment],
    ])
    blocks.push({
      title: alsoLeader ? 'Dónde vota' : 'Como afiliado',
      fields: [
        ...present(
          alsoLeader
            ? []
            : [
                ['Grupo', a.group?.name],
                ['Coordinador', a.coordinator ? `${a.coordinator.name} (CC ${a.coordinator.cedula})` : ''],
                ['Líder', a.leader ? `${a.leader.name} (CC ${a.leader.cedula})` : ''],
              ],
        ),
        ['Censo', CROSS_STATUS[a.crossStatus]?.label ?? a.crossStatus],
        ...(voting.length > 0
          ? voting
          : [
              [
                'Puesto de votación',
                a.crossStatus === 'not_crossed' ? 'Todavía no se ha cruzado contra el censo' : 'No apareció en el censo',
              ],
            ]),
        ...present([
          ['Foto del volante', hasPhotos ? PHOTO_STATUS[a.photoStatus]?.label : ''],
          ['Registrado', alsoLeader ? '' : date(a.registeredAt)],
          [
            'Llamadas',
            hasCalls && !alsoLeader && a.calls
              ? a.calls.total === 0
                ? 'Nadie lo ha llamado todavía'
                : `${a.calls.total} — la última: ${CALL_RESULT_LABEL[a.calls.last?.result] ?? a.calls.last?.result} (${date(a.calls.last?.calledAt)}${a.calls.last?.callerName ? `, ${a.calls.last.callerName}` : ''})`
              : '',
          ],
          [
            'Marcado para eliminar',
            a.pedagogyFlagReason ? (AFFILIATE_FLAG_REASON_LABEL[a.pedagogyFlagReason] ?? a.pedagogyFlagReason) : '',
          ],
        ]),
      ],
    })
  }

  const c = detail.coordinator
  if (c) {
    const t = c.totals
    const table = c.leaders.map((l, i) => ({
      '#': i + 1,
      Líder: l.name,
      Cédula: l.cedula,
      Teléfono: l.phone || '',
      Afiliados: l.counts.affiliates,
      'En censo': l.counts.inCensus,
      '% en censo': pct(l.counts.inCensus, l.counts.affiliates),
    }))
    if (table.length > 0) {
      table.push({
        '#': '',
        Líder: `TOTAL: ${fmt(t.leaders)} ${t.leaders === 1 ? 'líder' : 'líderes'}`,
        Cédula: '',
        Teléfono: '',
        Afiliados: t.affiliates,
        'En censo': t.inCensus,
        '% en censo': pct(t.inCensus, t.affiliates),
      })
    }
    blocks.push({
      title: 'Como coordinador',
      fields: present([
        ['Grupo', c.group?.name],
        ['Líderes', fmt(t.leaders)],
        ['Afiliados', fmt(t.affiliates)],
        ['En censo', censusText(t.inCensus, t.affiliates)],
        ['Fotos aprobadas', hasPhotos ? `${fmt(t.photoApproved)}${t.photoPending > 0 ? ` (${fmt(t.photoPending)} por validar)` : ''}` : ''],
      ]),
    })
    blocks.push({ title: 'Sus líderes', table, empty: 'Todavía no tiene líderes.' })
  }

  const l = detail.leader
  if (l) {
    const t = l.totals
    const table = l.affiliates.map((af, i) => ({
      '#': i + 1,
      Afiliado: af.isSelf ? `${af.name} (él mismo)` : af.name,
      Cédula: af.cedula,
      Teléfono: af.phone || '',
      Censo: CROSS_STATUS[af.crossStatus]?.label ?? af.crossStatus,
      Puesto: af.votingPlace || '',
      Mesa: af.votingTable || '',
      ...(hasPhotos ? { Foto: PHOTO_STATUS[af.photoStatus]?.label ?? '' } : {}),
    }))
    if (table.length > 0) {
      table.push({
        ...Object.fromEntries(Object.keys(table[0]).map((k) => [k, ''])),
        Afiliado: `TOTAL: ${fmt(t.affiliates)} ${t.affiliates === 1 ? 'afiliado' : 'afiliados'}`,
        Censo: `${fmt(t.inCensus)} en censo`,
      })
    }
    blocks.push({
      title: 'Como líder',
      fields: present([
        ['Coordinador', l.coordinator ? `${l.coordinator.name} (CC ${l.coordinator.cedula})` : ''],
        ['Grupo', l.group?.name],
        ['Pedagogía', l.pedagogyStatus ? (STATUS_LABELS[l.pedagogyStatus] ?? l.pedagogyStatus) : ''],
        ['Afiliados', fmt(t.affiliates)],
        ['En censo', censusText(t.inCensus, t.affiliates)],
        [
          'No encontrados',
          t.notFound > 0 || t.notCrossed > 0 ? `${fmt(t.notFound)}${t.notCrossed > 0 ? ` (${fmt(t.notCrossed)} sin cruzar)` : ''}` : '',
        ],
        ['Fotos aprobadas', hasPhotos ? `${fmt(t.photoApproved)}${t.photoPending > 0 ? ` (${fmt(t.photoPending)} por validar)` : ''}` : ''],
      ]),
    })
    blocks.push({ title: 'Sus afiliados', table, empty: 'Todavía no tiene afiliados.' })
  }

  return {
    name: personName(p),
    subtitle: [`CC ${p.cedula}`, roles.length > 0 ? roles.join(' · ') : 'Sin rol en la campaña'].join(' · '),
    blocks,
  }
}

export function personSheetFilename(detail, stamp) {
  const slug = personName(detail.person)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
  return `ficha_${slug || detail.person.cedula}_${stamp}.pdf`
}

// La foto en el PDF: cabe en la caja (ancho × alto) sin deformarse
export function photoBox(width, height, maxWidth, maxHeight) {
  if (!width || !height) return { width: maxWidth, height: maxHeight }
  const scale = Math.min(maxWidth / width, maxHeight / height)
  return { width: Math.round(width * scale * 10) / 10, height: Math.round(height * scale * 10) / 10 }
}
