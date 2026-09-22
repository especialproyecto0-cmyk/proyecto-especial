import { Injectable, ForbiddenException, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Leader, PedagogyStatus } from '../leaders/leader.entity.js';
import { PedagogyNote } from './pedagogy-note.entity.js';
import { PedagogyAssignment } from './pedagogy-assignment.entity.js';
import { User } from '../users/user.entity.js';
import { cloudinary, CLOUDINARY_API_SECRET, CLOUDINARY_API_KEY, CLOUDINARY_CLOUD_NAME } from '../shared/cloudinary.util.js';

export type PedagogyPhotoType = 'leader' | 'house';

interface CreateNoteInput {
  leaderCedula: string;
  status: PedagogyStatus;
  hasPublicity: boolean | null;
  addressCorrect: boolean | null;
  phoneCorrect: boolean | null;
  notes: string | null;
}

@Injectable()
export class PedagogyService {
  constructor(
    @InjectRepository(Leader) private readonly leadersRepository: Repository<Leader>,
    @InjectRepository(PedagogyNote) private readonly notesRepository: Repository<PedagogyNote>,
    @InjectRepository(PedagogyAssignment) private readonly assignmentsRepository: Repository<PedagogyAssignment>,
    @InjectRepository(User) private readonly usersRepository: Repository<User>,
  ) {}

  private async getAssignedCoordinatorCedulas(pedagogoCedula: string): Promise<string[]> {
    const assignments = await this.assignmentsRepository.find({ where: { pedagogoCedula } });
    return assignments.map((a) => a.coordinatorCedula);
  }

  // Verifica que este líder caiga bajo uno de los coordinadores asignados al
  // pedagogo — sin esto, cualquier pedagogo podría evaluar a cualquier líder
  // del sistema con solo saber su cédula.
  async assertPedagogoCanAccessLeader(pedagogoCedula: string, leaderCedula: string): Promise<Leader> {
    const leader = await this.leadersRepository.findOneBy({ personCedula: leaderCedula });
    if (!leader) {
      throw new NotFoundException('Líder no encontrado');
    }
    const assigned = await this.assignmentsRepository.existsBy({
      pedagogoCedula,
      coordinatorCedula: leader.coordinatorCedula,
    });
    if (!assigned) {
      throw new ForbiddenException('Este líder no está entre tus coordinadores asignados');
    }
    return leader;
  }

  // Líderes que le tocan a este Pedagogo — todos los que caen bajo sus
  // Coordinadores asignados, con su último estado de pedagogía.
  async getMyLeaders(pedagogoCedula: string): Promise<Leader[]> {
    const coordinatorCedulas = await this.getAssignedCoordinatorCedulas(pedagogoCedula);
    if (coordinatorCedulas.length === 0) return [];

    return this.leadersRepository.find({
      where: { coordinatorCedula: In(coordinatorCedulas) },
      relations: ['person', 'coordinator', 'coordinator.person'],
      order: { person: { firstName: 'ASC', lastName: 'ASC' } },
    });
  }

  async getNotesForLeader(leaderCedula: string): Promise<PedagogyNote[]> {
    return this.notesRepository.find({
      where: { leaderCedula },
      relations: ['reviewedByPerson'],
      order: { createdAt: 'DESC' },
    });
  }

  async createNote(pedagogoCedula: string, input: CreateNoteInput): Promise<PedagogyNote> {
    if (!input.leaderCedula || !input.status) {
      throw new BadRequestException('Falta el líder o el estado de la nota');
    }
    // Campos obligatorios — el frontend ya los exige, pero se valida también
    // aquí para que no se pueda guardar una nota vacía saltándose el formulario.
    if (input.hasPublicity === null || input.addressCorrect === null || input.phoneCorrect === null) {
      throw new BadRequestException('Falta responder si tenía publicidad, si la dirección o el teléfono son correctos');
    }
    if (!input.notes || !input.notes.trim()) {
      throw new BadRequestException('Falta la observación de la visita');
    }

    await this.assertPedagogoCanAccessLeader(pedagogoCedula, input.leaderCedula);

    const note = this.notesRepository.create({
      leaderCedula: input.leaderCedula,
      reviewedByCedula: pedagogoCedula,
      status: input.status,
      hasPublicity: input.hasPublicity,
      addressCorrect: input.addressCorrect,
      phoneCorrect: input.phoneCorrect,
      notes: input.notes.trim(),
    });
    const saved = await this.notesRepository.save(note);

    // El líder cachea el estado de su ÚLTIMA visita, para listar/filtrar rápido
    // sin tener que calcular "la nota más reciente" cada vez.
    await this.leadersRepository.update({ personCedula: input.leaderCedula }, { pedagogyStatus: input.status });

    return saved;
  }

  private async assertPedagogoOwnsNote(pedagogoCedula: string, noteId: number): Promise<PedagogyNote> {
    const note = await this.notesRepository.findOneBy({ id: noteId });
    if (!note) {
      throw new NotFoundException('Nota no encontrada');
    }
    if (note.reviewedByCedula !== pedagogoCedula) {
      throw new ForbiddenException('Esta nota no es tuya');
    }
    return note;
  }

  // GET .../upload-signature — mismo patrón que affiliates.controller.ts:
  // permiso firmado y temporal para subir DIRECTO a Cloudinary desde el navegador.
  async getUploadSignature(noteId: number, photoType: PedagogyPhotoType, pedagogoCedula: string) {
    await this.assertPedagogoOwnsNote(pedagogoCedula, noteId);

    const timestamp = Math.round(Date.now() / 1000);
    const folder = 'eve-pedagogia';
    const publicId = `${noteId}-${photoType}`;
    const type = 'authenticated';

    const signature = cloudinary.utils.api_sign_request(
      { timestamp, folder, public_id: publicId, type, overwrite: true },
      CLOUDINARY_API_SECRET,
    );

    return {
      signature,
      timestamp,
      folder,
      publicId,
      type,
      apiKey: CLOUDINARY_API_KEY,
      cloudName: CLOUDINARY_CLOUD_NAME,
    };
  }

  async savePhoto(noteId: number, photoType: PedagogyPhotoType, photoPath: string, pedagogoCedula: string): Promise<PedagogyNote> {
    await this.assertPedagogoOwnsNote(pedagogoCedula, noteId);

    if (!photoPath) {
      throw new BadRequestException('Falta la ruta de la foto');
    }

    const field = photoType === 'leader' ? 'leaderPhotoPath' : 'housePhotoPath';
    await this.notesRepository.update(noteId, { [field]: photoPath });
    return this.notesRepository.findOneByOrFail({ id: noteId });
  }

  async getPhotoUrl(noteId: number, photoType: PedagogyPhotoType, user: { role: string; personCedula: string }) {
    const note = await this.notesRepository.findOneBy({ id: noteId });
    if (!note) {
      throw new NotFoundException('Nota no encontrada');
    }
    if (user.role === 'pedagogo' && note.reviewedByCedula !== user.personCedula) {
      throw new ForbiddenException('Esta nota no es tuya');
    }

    const photoPath = photoType === 'leader' ? note.leaderPhotoPath : note.housePhotoPath;
    if (!photoPath) {
      throw new BadRequestException('Esta nota no tiene esa foto');
    }

    const url = cloudinary.url(photoPath, { type: 'authenticated', sign_url: true, secure: true });
    return { url };
  }

  // ---- Vistas de Admin ----

  async getFlagged(): Promise<Leader[]> {
    return this.leadersRepository.find({
      where: { pedagogyStatus: 'flagged' },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
  }

  async getRevisit(): Promise<Leader[]> {
    return this.leadersRepository.find({
      where: { pedagogyStatus: 'revisit' },
      relations: ['person', 'coordinator', 'coordinator.person'],
    });
  }

  async getPedagogos(): Promise<User[]> {
    return this.usersRepository.find({ where: { role: 'pedagogo' }, relations: ['person'] });
  }

  async getAssignments(): Promise<PedagogyAssignment[]> {
    return this.assignmentsRepository.find({ relations: ['pedagogo', 'coordinator', 'coordinator.person'] });
  }

  async assign(pedagogoCedula: string, coordinatorCedula: string): Promise<PedagogyAssignment> {
    const exists = await this.assignmentsRepository.existsBy({ pedagogoCedula, coordinatorCedula });
    if (exists) {
      throw new BadRequestException('Ese coordinador ya está asignado a este pedagogo');
    }
    const assignment = this.assignmentsRepository.create({ pedagogoCedula, coordinatorCedula });
    return this.assignmentsRepository.save(assignment);
  }

  async unassign(id: number): Promise<{ deleted: boolean }> {
    const result = await this.assignmentsRepository.delete(id);
    return { deleted: (result.affected ?? 0) > 0 };
  }

  // Cuántas notas se borrarían de este líder, para mostrarlo ANTES de confirmar
  async previewDeleteNotes(leaderCedula: string): Promise<{ notes: number }> {
    const notes = await this.notesRepository.count({ where: { leaderCedula } });
    return { notes };
  }

  // Borra TODAS las notas de Pedagogía de un líder puntual (no borra al líder
  // ni sus afiliados, eso es otra herramienta) y le limpia el estado cacheado
  // — mismo patrón que wipeLeader en system.service.ts, un nivel más específico.
  async deleteNotesForLeader(leaderCedula: string): Promise<{ deleted: number }> {
    const result = await this.notesRepository.delete({ leaderCedula });
    await this.leadersRepository.update({ personCedula: leaderCedula }, { pedagogyStatus: null });
    return { deleted: result.affected ?? 0 };
  }
}
