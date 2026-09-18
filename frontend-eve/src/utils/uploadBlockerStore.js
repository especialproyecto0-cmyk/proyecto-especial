// Store simple con "pub/sub": nos permite avisar a TODA la app cuando hay una
// carga en curso, sin tener que pasar props por varios componentes ni tocar
// App.jsx / AdminLayout.jsx. Cualquier componente puede "prender" el bloqueo
// (setUploadBlocker(true, mensaje)) y cualquier componente puede "escucharlo"
// (subscribeUploadBlocker) para reaccionar — en este caso, para mostrar la
// pantalla que tapa todo.

let listeners = []
let state = { active: false, message: '' }

export function getUploadBlockerState() {
    return state
}

export function setUploadBlocker(active, message = '') {
    state = { active, message }
    listeners.forEach((listener) => listener(state))
}

export function subscribeUploadBlocker(listener) {
    listeners.push(listener)
    // Se llama al "desmontar" el componente que escuchaba, para no dejar fugas de memoria
    return () => {
        listeners = listeners.filter((l) => l !== listener)
    }
}