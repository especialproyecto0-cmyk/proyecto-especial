import { useState, useEffect } from "react";
import api from "../api/axios.js";
import { fullName } from "../utils/pedagogyUtils.js";
import {
  StatusBadge,
  NoteHistoryList,
  PersonSearchList,
} from "./pedagogyShared.jsx";
import PedagogoLocationsMap from "./PedagogoLocationsMap.jsx";
import PersonLink from "./PersonLink.jsx";
import SubTabs from "./SubTabs.jsx";
import { PedagogoAssignmentsList, LeaderList } from "./pedagogyLists.jsx";
import useUrlTab from "../hooks/useUrlTab.js";
import { LEADER_PEDAGOGY_TABS } from "../utils/pedagogyTabs.js";

// Las secciones de esta vista, con la misma palabra en la URL que usa el panel
// de Admin (#/pedagogia/lideres?vista=marcados lleva al mismo lugar).
const VIEWER_TABS = Object.fromEntries(
  ["map", "assignments", "lookup", "flagged", "revisit"].map((id) => [
    id,
    LEADER_PEDAGOGY_TABS[id],
  ]),
);

// Mismo detalle de un líder que usa PedagogyAdminPanel (notas + estado) — se
// repite acá, chiquito, en vez de exportarlo desde ese archivo, para que esta
// vista de consulta quede independiente del panel de Admin.
function LeaderNotesView({ leader, onBack }) {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get(`/pedagogy/leaders/${leader.personCedula}/notes`).then((res) => {
      setNotes(res.data);
      setLoading(false);
    });
  }, [leader.personCedula]);

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <button
        onClick={onBack}
        className="text-sm text-purple-600 hover:underline mb-3"
      >
        ← Volver
      </button>
      <div className="flex items-center justify-between mb-1">
        <PersonLink cedula={leader.personCedula} className="font-medium">
          {fullName(leader.person)}
        </PersonLink>
        <StatusBadge status={leader.pedagogyStatus} />
      </div>
      <p className="text-xs text-gray-500 mb-4">
        CC {leader.personCedula} — Coordinador:{" "}
        <PersonLink cedula={leader.coordinatorCedula}>
          {fullName(leader.coordinator?.person)}
        </PersonLink>
      </p>
      <NoteHistoryList notes={notes} loading={loading} />
    </div>
  );
}

// Vista de consulta para el Visor (ver PedagogyModule/StaffDashboard) — mismos
// datos que PedagogyAdminPanel, sin acciones (nada de asignar, marcar ni
// borrar aquí; eso tampoco lo deja hacer el backend así se intente).
// Antes era UNA sola página con todo seguido: con 120 Pedagogos y cientos de
// marcados medía 60 pantallas de alto en el celular. Ahora cada parte es una
// pestaña, y cada lista tiene buscador y "Ver más".
function ViewerPedagogyPanel() {
  const [tab, setTab] = useUrlTab("vista", VIEWER_TABS, "map");
  const [pedagogos, setPedagogos] = useState([]);
  const [coordinators, setCoordinators] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [flagged, setFlagged] = useState([]);
  const [revisit, setRevisit] = useState([]);
  const [loading, setLoading] = useState(true);

  const [viewingLeader, setViewingLeader] = useState(null);
  const [lookupCoordinator, setLookupCoordinator] = useState(null);
  const [lookupLeaders, setLookupLeaders] = useState([]);
  const [loadingLookupLeaders, setLoadingLookupLeaders] = useState(false);

  useEffect(() => {
    Promise.all([
      api.get("/pedagogy/pedagogos"),
      api.get("/coordinators"),
      api.get("/pedagogy/assignments"),
      api.get("/pedagogy/flagged"),
      api.get("/pedagogy/revisit"),
    ]).then(
      ([pedagogosRes, coordsRes, assignmentsRes, flaggedRes, revisitRes]) => {
        setPedagogos(pedagogosRes.data);
        setCoordinators(coordsRes.data);
        setAssignments(assignmentsRes.data);
        setFlagged(flaggedRes.data);
        setRevisit(revisitRes.data);
        setLoading(false);
      },
    );
  }, []);

  async function handleSelectCoordinator(cedula) {
    const coordinator = coordinators.find((c) => c.personCedula === cedula);
    if (!coordinator) return;
    setLookupCoordinator(coordinator);
    setLookupLeaders([]);
    setLoadingLookupLeaders(true);
    try {
      const res = await api.get(`/leaders/by-coordinator/${cedula}`);
      setLookupLeaders(res.data);
    } finally {
      setLoadingLookupLeaders(false);
    }
  }

  if (loading)
    return <div className="p-4 text-center text-gray-500">Cargando...</div>;

  if (viewingLeader) {
    return (
      <LeaderNotesView
        leader={viewingLeader}
        onBack={() => setViewingLeader(null)}
      />
    );
  }

  const tabs = [
    { id: "map", label: "Mapa" },
    { id: "assignments", label: `Pedagogos (${pedagogos.length})` },
    { id: "lookup", label: "Por Coordinador" },
    { id: "flagged", label: `Marcados (${flagged.length})` },
    { id: "revisit", label: `Volver a ver (${revisit.length})` },
  ];
  const coordinatorSearchItems = coordinators.map((c) => ({
    cedula: c.personCedula,
    name: fullName(c.person),
  }));

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-gray-800">
          Pedagogía de Líderes
        </h2>
        <p className="text-sm text-gray-500">
          Vista de consulta — aquí solo se mira, no se puede asignar, marcar ni
          borrar nada.
        </p>
      </div>

      <SubTabs tabs={tabs} active={tab} onSelect={setTab} />

      {tab === "map" && (
        <PedagogoLocationsMap
          endpoint="/pedagogy/pedagogos-locations"
          title="Dónde están los Pedagogos ahora"
        />
      )}

      {tab === "assignments" && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="font-medium text-gray-800 mb-3">
            Pedagogos y qué coordinadores tienen asignados
          </p>
          {pedagogos.length === 0 ? (
            <p className="text-sm text-gray-400">
              Todavía no hay ningún Pedagogo creado.
            </p>
          ) : (
            <PedagogoAssignmentsList
              pedagogos={pedagogos}
              assignments={assignments}
            />
          )}
        </div>
      )}

      {tab === "lookup" && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="font-medium text-gray-800 mb-1">
            Consultar por Coordinador
          </p>
          <p className="text-xs text-gray-500 mb-3">
            Qué se le ha hecho a un Coordinador y a sus Líderes en Pedagogía.
          </p>

          {!lookupCoordinator ? (
            <PersonSearchList
              items={coordinatorSearchItems}
              onSelect={handleSelectCoordinator}
              placeholder="Buscar coordinador..."
            />
          ) : (
            <>
              <div className="flex items-center justify-between mb-3">
                <p className="text-sm font-medium text-gray-800">
                  Coordinador:{" "}
                  <PersonLink cedula={lookupCoordinator.personCedula}>
                    {fullName(lookupCoordinator.person)}
                  </PersonLink>
                </p>
                <button
                  onClick={() => {
                    setLookupCoordinator(null);
                    setLookupLeaders([]);
                  }}
                  className="text-xs text-purple-600 hover:underline"
                >
                  Cambiar
                </button>
              </div>
              {loadingLookupLeaders ? (
                <p className="text-sm text-gray-500">Cargando...</p>
              ) : (
                <LeaderList
                  leaders={lookupLeaders}
                  emptyMessage="Este coordinador no tiene líderes."
                  onOpen={setViewingLeader}
                  withStatus
                />
              )}
            </>
          )}
        </div>
      )}

      {tab === "flagged" && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="font-medium text-gray-800 mb-3">
            Marcados para eliminar{" "}
            {flagged.length > 0 && (
              <span className="text-red-600">({flagged.length})</span>
            )}
          </p>
          <LeaderList
            leaders={flagged}
            emptyMessage="Nadie marcado por ahora."
            onOpen={setViewingLeader}
            showCoordinator
            withStatus
          />
        </div>
      )}

      {tab === "revisit" && (
        <div className="bg-white rounded-lg shadow p-4">
          <p className="font-medium text-gray-800 mb-3">
            Pendientes de volver a ver{" "}
            {revisit.length > 0 && (
              <span className="text-yellow-700">({revisit.length})</span>
            )}
          </p>
          <LeaderList
            leaders={revisit}
            emptyMessage="Nadie pendiente por ahora."
            onOpen={setViewingLeader}
            showCoordinator
            withStatus
          />
        </div>
      )}
    </div>
  );
}

export default ViewerPedagogyPanel;
