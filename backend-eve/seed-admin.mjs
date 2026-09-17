// Script de UNA SOLA VEZ para crear el primer usuario Admin.
// Se corre directo en tu terminal — la contraseña que pongas aquí nunca sale
// de tu computador, no hace falta compartirla con nadie.
//
// CÓMO USARLO:
// 1. Edita las 5 variables de abajo (CEDULA, FIRST_NAME, LAST_NAME, USERNAME, PASSWORD)
// 2. Guarda el archivo
// 3. En la terminal, parado en backend-eve/, corre:  node seed-admin.mjs
// 4. Si dice "Listo. Usuario admin creado", ya puedes iniciar sesión en EVE con
//    el USERNAME y PASSWORD que pusiste aquí.
// 5. Puedes borrar este archivo después si quieres (o dejarlo, por si necesitas
//    crear otro admin de emergencia algún día — solo cambia los datos y corres de nuevo).

import 'dotenv/config'
import { Client } from 'pg'
import bcrypt from 'bcrypt'

// ---- EDITA ESTOS 5 DATOS ANTES DE CORRER EL SCRIPT ----
const CEDULA = '1892200815'
const FIRST_NAME = 'ADMIN'
const LAST_NAME = 'ADMIN'
const USERNAME = 'EVEADMIN'
const PASSWORD = 'Jorge_189220'
// --------------------------------------------------------

async function main() {
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  })
  await client.connect()

  const passwordHash = await bcrypt.hash(PASSWORD, 10)

  // ON CONFLICT ... DO NOTHING: si ya existe esa cédula/usuario, no falla ni duplica,
  // simplemente no hace nada — así puedes correr el script más de una vez sin miedo
  await client.query(
    `INSERT INTO persons (cedula, "firstName", "lastName")
     VALUES ($1, $2, $3)
     ON CONFLICT (cedula) DO NOTHING`,
    [CEDULA, FIRST_NAME, LAST_NAME],
  )

  await client.query(
    `INSERT INTO users ("personCedula", username, "passwordHash", role)
     VALUES ($1, $2, $3, 'admin')
     ON CONFLICT (username) DO NOTHING`,
    [CEDULA, USERNAME, passwordHash],
  )

  console.log('Listo. Usuario admin creado:', USERNAME)
  await client.end()
}

main().catch((err) => {
  console.error('Error creando el admin:', err)
  process.exit(1)
})
