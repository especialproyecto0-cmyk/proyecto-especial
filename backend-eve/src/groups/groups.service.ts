import { Injectable, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Group } from './group.entity.js';

@Injectable()
export class GroupsService {
  constructor(
    @InjectRepository(Group)
    private readonly groupsRepository: Repository<Group>,
  ) {}

  findAll(): Promise<Group[]> {
    return this.groupsRepository.find();
  }

  findOne(code: string): Promise<Group | null> {
    return this.groupsRepository.findOneBy({ code });
  }

  // Sin este chequeo, crear un Grupo con un código repetido tumbaba con un error
  // crudo de Postgres (llave duplicada) en vez de decir con claridad qué pasó.
  async create(data: Partial<Group>): Promise<Group> {
    if (data.code) {
      const existing = await this.groupsRepository.findOneBy({ code: data.code });
      if (existing) {
        throw new BadRequestException(`Ya existe un Grupo con el código "${data.code}" (${existing.name})`);
      }
    }
    const group = this.groupsRepository.create(data);
    return this.groupsRepository.save(group);
  }

  async update(code: string, data: { name?: string }): Promise<Group> {
    const group = await this.groupsRepository.findOneBy({ code });
    if (!group) {
      throw new BadRequestException(`No existe el Grupo "${code}"`);
    }
    if (data.name) group.name = data.name;
    return this.groupsRepository.save(group);
  }

  // No se deja borrar un grupo con coordinadores debajo — hay que reasignarlos
  // o borrarlos primero.
  async remove(code: string): Promise<void> {
    const group = await this.groupsRepository.findOneBy({ code });
    if (!group) {
      throw new BadRequestException(`No existe el Grupo "${code}"`);
    }

    const [{ count }] = await this.groupsRepository.manager.query(
      'SELECT count(*)::int AS count FROM coordinators WHERE "groupCode" = $1',
      [code],
    );
    if (count > 0) {
      throw new BadRequestException(
        `No se puede eliminar: este grupo todavía tiene ${count} coordinador(es). Reasígnalos a otro grupo o bórralos primero.`,
      );
    }

    await this.groupsRepository.delete({ code });
  }
}