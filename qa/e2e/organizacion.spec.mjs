import { test, expect } from '@playwright/test'
import { CONFIGURED_ROLES } from '../lib/env.mjs'
import { getOk } from '../lib/api.mjs'
import { enterAs, settle, expectHealthy, resetWatch, ficha, firstRealOption, shownCount, previewReady, preview, swipe } from './lib.mjs'
import { titleCaseName } from '../../frontend-eve/src/utils/homeSummary.js'

// Organización y la ficha de la persona, usadas como lo haría el Admin: filtros, pestañas, abrir
// fichas, pasar de una a otra, sus filtros, sus fotos y sus cruces. Solo se mira: nada se guarda.
// Lo que dependa de datos que la campaña de prueba no tenga se salta diciendo por qué.

const desktop = (info) => info.project.name === 'computador'
// Como sale en pantalla: con mayúscula inicial (punto 92)
const nameOf = (p) => titleCaseName(`${p.person.firstName} ${p.person.lastName}`.trim())

// Abrir la ficha de un líder de la lista: la lista muestra de a 30 (sobre todo
// en el celular), así que primero se busca por su nombre, como lo haría alguien
async function openLeader(page, name) {
  const search = page.locator('main').getByPlaceholder('Buscar por nombre o cédula...')
  await search.fill(name)
  await settle(page, 300)
  await page.locator('main').getByRole('button', { name, exact: true }).first().click()
}

test.describe('Organización y fichas', () => {
  test.skip(!CONFIGURED_ROLES.includes('admin'), 'sin usuario Admin')

  test('[org-grupos] la pestaña Grupos lista cada grupo con su gente', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const groups = await getOk('/groups', 'admin')
    const coordinators = await getOk('/coordinators', 'admin')
    test.skip(!groups.length, 'la campaña de prueba no tiene grupos')
    await page.goto('/#/organizacion/grupos')
    await settle(page)
    for (const g of groups) {
      const people = coordinators.filter((c) => c.groupCode === g.code || c.group?.code === g.code).length
      const row = page.getByRole('row').filter({ hasText: g.name })
      await expect(row.first(), `grupo ${g.name}`).toBeVisible()
      if (desktop(test.info())) await expect(row.first()).toContainText(String(people))
    }
    await expectHealthy(page, w)
  })

  test('[org-lid] en Líderes, el filtro por coordinador deja solo los de ese coordinador', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    const select = page.locator('main select').first()
    const option = await firstRealOption(select)
    test.skip(!option, 'no hay coordinadores para filtrar')
    await select.selectOption(option.value)
    await settle(page, 400)
    const expected = leaders.filter((l) => l.coordinatorCedula === option.value).length
    expect((await shownCount(page)).filtered, `líderes de ${option.label}`).toBe(expected)
    if (desktop(test.info())) {
      const rows = page.locator('main tbody tr')
      await expect(rows).toHaveCount(expected)
      for (const text of await rows.allInnerTexts()) expect(text, 'cada fila es de ese coordinador').toContain(option.label)
    }
    await expectHealthy(page, w)
  })

  test('[org-afil] en Afiliados, los números del filtro de foto cuadran con la lista', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    await page.goto('/#/organizacion/afiliados')
    await settle(page)
    const total = (await shownCount(page)).total
    const states = page.locator('main select').nth(1)
    const options = await states.locator('option').evaluateAll((os) => os.map((o) => ({ value: o.value, label: o.textContent.trim() })))
    let sum = 0
    for (const o of options.filter((x) => x.value && !/^Todos/.test(x.label))) {
      await states.selectOption(o.value)
      await settle(page, 300)
      const { filtered } = await shownCount(page)
      sum += filtered
      if (desktop(test.info()) && filtered > 0 && filtered <= 50) {
        const rows = page.locator('main tbody tr')
        await expect(rows, `filas con «${o.label}»`).toHaveCount(filtered)
        const word = o.label.replace(/^(✓ )?/, '').split(' ')[0]
        for (const text of await rows.allInnerTexts()) expect(text, `cada fila dice «${o.label}»`).toContain(word)
      }
    }
    expect(sum, 'los estados suman el total de afiliados').toBe(total)
    await expectHealthy(page, w)
  })

  test('[org-ficha] [fic-coord] tocar un coordinador abre su ficha con sus cifras y sus líderes', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const coordinators = await getOk('/coordinators', 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const withLeaders = coordinators
      .map((c) => ({ c, leaders: leaders.filter((l) => l.coordinatorCedula === c.personCedula) }))
      .sort((a, b) => b.leaders.length - a.leaders.length)[0]
    test.skip(!withLeaders?.leaders.length, 'ningún coordinador tiene líderes')
    await page.goto('/#/organizacion/coordinadores')
    await settle(page)
    await page.getByRole('button', { name: nameOf(withLeaders.c), exact: true }).first().click()
    const f = ficha(page)
    await expect(f.getByRole('heading', { name: nameOf(withLeaders.c), level: 3 })).toBeVisible()
    await expect(f.getByText(`CC ${withLeaders.c.personCedula}`)).toBeVisible()
    await expect(f.getByRole('heading', { name: 'Como Coordinador' })).toBeVisible()
    await expect(f.getByRole('heading', { name: 'Sus líderes' })).toBeVisible()
    for (const l of withLeaders.leaders) await expect(f.getByRole('button', { name: nameOf(l), exact: true }).first()).toBeVisible()
    // Con muchos líderes sale el buscador: filtra
    const search = f.getByPlaceholder(/Buscar/)
    if (await search.count()) {
      await search.first().fill(withLeaders.leaders[0].person.firstName)
      await expect(f.getByRole('button', { name: nameOf(withLeaders.leaders[0]), exact: true }).first()).toBeVisible()
    }
    await expectHealthy(page, w)
  })

  test('[fic-cadena] dentro de la ficha se pasa al coordinador y «← Atrás» regresa', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const coordinators = await getOk('/coordinators', 'admin')
    const leader = leaders.find((l) => l.coordinatorCedula)
    test.skip(!leader, 'no hay líderes con coordinador')
    const coord = coordinators.find((c) => c.personCedula === leader.coordinatorCedula)
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    await page.locator('main').getByRole('button', { name: nameOf(leader), exact: true }).first().click()
    const f = ficha(page)
    await expect(f.getByRole('heading', { name: nameOf(leader), level: 3 })).toBeVisible()
    await f.getByRole('button', { name: nameOf(coord), exact: true }).first().click()
    await expect(f.getByRole('heading', { name: nameOf(coord), level: 3 })).toBeVisible()
    await f.getByRole('button', { name: '← Atrás' }).click()
    await expect(f.getByRole('heading', { name: nameOf(leader), level: 3 })).toBeVisible()
    // Cerrar deja la pantalla de antes
    await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    await expect(page.getByText(/^Ficha de la persona/)).toBeHidden()
    await expect(page.getByRole('tab', { name: 'Líderes', selected: true })).toBeVisible()
    await expectHealthy(page, w)
  })

  test('[fic-lider] en la ficha de un líder, los filtros de sus afiliados cambian la lista', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const leader = leaders[0]
    test.skip(!leader, 'no hay líderes')
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    await page.locator('main').getByRole('button', { name: nameOf(leader), exact: true }).first().click()
    const f = ficha(page)
    await expect(f.getByRole('heading', { name: 'Sus afiliados' })).toBeVisible()
    const list = f.getByRole('heading', { name: 'Sus afiliados' }).locator('xpath=..')
    const count = async () => list.getByText(/^CC \d/).count()
    const all = await count()
    const seen = {}
    for (const filter of ['En censo', 'No encontrados', 'Sin cruzar']) {
      await f.getByRole('button', { name: filter, exact: true }).click()
      seen[filter] = await count()
      const word = { 'En censo': 'En censo', 'No encontrados': 'No encontrado en censo', 'Sin cruzar': 'Sin cruzar' }[filter]
      if (seen[filter]) {
        const labels = await list.getByText(new RegExp(`^${word}`)).count()
        expect(labels, `con «${filter}» cada uno dice «${word}»`).toBeGreaterThanOrEqual(seen[filter])
      }
    }
    await f.getByRole('button', { name: 'Todos', exact: true }).click()
    expect(await count(), '«Todos» vuelve a la lista completa').toBe(all)
    expect(seen['En censo'] + seen['No encontrados'] + seen['Sin cruzar'], 'los tres filtros suman todos').toBe(all)
    await expectHealthy(page, w)
  })

  test('[fic-cruces] «Cruces con otros líderes» muestra quién se quedó con cada cédula', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const claims = await getOk('/affiliates/claims', 'admin')
    test.skip(!claims.length, 'la campaña de prueba no tiene cédulas cruzadas entre líderes')
    const c = claims[0]
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    await openLeader(page, titleCaseName(c.loser.name))
    const f = ficha(page)
    await f.getByRole('button', { name: /Cruces con otros líderes/ }).click()
    await expect(f.getByText(/^Cruzado no ingresado/)).toBeVisible()
    const item = f.getByRole('listitem').filter({ hasText: c.cedula })
    await expect(item.first(), `la cédula ${c.cedula} dice de quién es`).toContainText('ya es de')
    await expect(item.first().getByRole('button', { name: c.winner.name })).toBeVisible()
    // Y los Excel y PDF de los cruces se arman
    if (desktop(test.info())) {
      await f.getByRole('button', { name: 'Ver PDF' }).click()
      await previewReady(page)
      await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
      await expect(preview(page)).toBeHidden()
    }
    await expectHealthy(page, w)
  })

  test('[fic-fotos] el visor de fotos de la ficha pasa con flechas, deslizando y se cierra con Esc', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const leaders = await getOk('/leaders', 'admin')
    await page.goto('/#/organizacion/lideres')
    await settle(page)
    // Un líder con varias fotos (la foto de la visita del pedagogo y la de la casa)
    let opened = false
    for (const l of leaders) {
      await openLeader(page, nameOf(l))
      const button = ficha(page).getByRole('button', { name: /^📷 Fotos \((\d+)\)/ })
      await expect(ficha(page).getByRole('heading', { name: nameOf(l), level: 3 })).toBeVisible()
      await settle(page, 300)
      const label = (await button.count()) ? await button.innerText() : ''
      if (Number(label.match(/\((\d+)\)/)?.[1] ?? 0) >= 2) {
        await button.click()
        opened = true
        break
      }
      await page.getByRole('button', { name: 'Cerrar', exact: true }).click()
    }
    test.skip(!opened, 'ningún líder de prueba tiene dos fotos o más')
    const f = ficha(page)
    // La primera miniatura de «📷 Fotos» (no la foto de arriba de la ficha)
    await f.getByRole('button', { name: /^📷 Fotos \(/ }).locator('xpath=..').getByRole('button').nth(1).click()
    const viewer = page.getByRole('dialog', { name: 'Foto' })
    await expect(viewer).toBeVisible()
    const where = viewer.locator('p').last()
    await expect(where).toContainText(/1 de \d+/)
    await viewer.getByRole('button', { name: 'Foto siguiente' }).click()
    await expect(where).toContainText(/2 de \d+/)
    await page.keyboard.press('ArrowLeft')
    await expect(where).toContainText(/1 de \d+/)
    // Deslizar con el dedo hacia la izquierda pasa a la siguiente
    await swipe(viewer, -150)
    await expect(where).toContainText(/2 de \d+/)
    await page.keyboard.press('Escape')
    await expect(viewer).toBeHidden()
    await expectHealthy(page, w)
  })

  test('[fic-fotoslideres] las fotos de los líderes del coordinador: plegadas, el visor y la hoja en PDF', async ({ page }) => {
    const w = await enterAs(page, 'admin')
    const coordinators = await getOk('/coordinators', 'admin')
    const leaders = await getOk('/leaders', 'admin')
    const coord = coordinators.find((c) => leaders.filter((l) => l.coordinatorCedula === c.personCedula).length >= 2)
    test.skip(!coord, 'ningún coordinador tiene dos líderes o más')
    const mine = leaders.filter((l) => l.coordinatorCedula === coord.personCedula)
    const withoutPhoto = mine.filter((l) => !l.person.photoPath).length
    await page.goto('/#/organizacion/coordinadores')
    await settle(page)
    await page.locator('main').getByRole('button', { name: nameOf(coord), exact: true }).first().click()
    const f = ficha(page)
    const fold = f.getByRole('button', { name: new RegExp(`^📷 Fotos de sus líderes \\(${mine.length}\\)`) })
    await expect(fold, 'sale plegada, con cuántos líderes').toBeVisible()
    await expect(f.getByText('🖨 Imprimir hoja de fotos')).toBeHidden()
    await fold.click()
    await expect(f.getByRole('button', { name: /Imprimir hoja de fotos/ })).toBeVisible()
    if (withoutPhoto) {
      await expect(fold, 'dice cuántos no tienen foto').toContainText(`${withoutPhoto} sin foto`)
      await expect(f.getByText('Sin foto', { exact: true })).toHaveCount(withoutPhoto)
    }
    // Las fotos de la grilla (no la de arriba de la ficha, que es la del coordinador)
    const photos = f.getByRole('button', { name: new RegExp(`^Ver la foto de (?!${nameOf(coord)})`) })
    const withPhoto = mine.length - withoutPhoto
    if (withPhoto >= 1) {
      await photos.first().click()
      const viewer = page.getByRole('dialog', { name: 'Foto' })
      await expect(viewer).toBeVisible()
      if (withPhoto >= 2) {
        const where = viewer.locator('p').last()
        await expect(where).toContainText(/1 de \d+/)
        await viewer.getByRole('button', { name: 'Foto siguiente' }).click()
        await expect(where).toContainText(/2 de \d+/)
        await swipe(viewer, 150)
        await expect(where).toContainText(/1 de \d+/)
      }
      await page.keyboard.press('Escape')
      await expect(viewer).toBeHidden()
    }
    if (desktop(test.info())) {
      resetWatch(w)
      await f.getByRole('button', { name: /Imprimir hoja de fotos/ }).click()
      const dialog = await previewReady(page)
      await expect(dialog).toContainText(/hoja/)
      await page.getByRole('button', { name: 'Cerrar vista previa' }).click()
    }
    await expectHealthy(page, w)
  })
})
