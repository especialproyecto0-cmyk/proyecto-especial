import { Injectable } from '@nestjs/common';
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

  create(data: Partial<Group>): Promise<Group> {
    const group = this.groupsRepository.create(data);
    return this.groupsRepository.save(group);
  }
}