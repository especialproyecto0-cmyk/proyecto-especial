import { useState } from 'react'
import Login from './pages/Login.jsx'

function App() {
  const [user, setUser] = useState(null)

  function handleLoginSuccess(loggedInUser) {
    setUser(loggedInUser)
  }

  // Si todavía no hay usuario logueado, mostramos el Login
  if (!user) {
    return <Login onLoginSuccess={handleLoginSuccess} />
  }

  // Una vez logueado, por ahora mostramos algo simple con sus datos
  // (aquí después irán las pantallas de Admin/Coordinador/Líder según el rol)
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-gray-800">
          Bienvenido, {user.username}
        </h1>
        <p className="text-gray-600">Rol: {user.role}</p>
      </div>
    </div>
  )
}

export default App