import { describe, it, expect, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { GroupsService } from './groups.service.js';
import { mockRepository } from '../../test/mock-repository.js';
import { Group } from './group.entity.js';

function build() {
  const repo = mockRepository<Group>();
  vi.mocked(repo.findOneBy).mockResolvedValue(null);
  vi.mocked(repo.create).mockImplementation((x: any) => x);
  vi.mocked(repo.save).mockImplementation(async (x: any) => x);
  return { service: new GroupsService(repo), repo };
}

describe('GroupsService', () => {
  it('should be defined', () => {
    const service = new GroupsService(mockRepository<Group>());
    expect(service).toBeDefined();
  });

  // Tanda A2, hallazgo n.º 169: el nombre de un grupo se repite en la lista de Coordinadores una vez por coordinador
  it('el código y el nombre tienen tope de largo, y solo se guardan esos dos campos', async () => {
    const { service, repo } = build();
    await expect(service.create({ code: 'G1', name: 'N'.repeat(121) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create({ code: 'C'.repeat(31), name: 'NORTE' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.create({ code: ' G1 ', name: ' NORTE ', extra: 'x' } as never)).resolves.toEqual({ code: 'G1', name: 'NORTE' });
    expect(repo.save).toHaveBeenCalledTimes(1);
  });
  it('al cambiarle el nombre, también', async () => {
    const { service, repo } = build();
    vi.mocked(repo.findOneBy).mockResolvedValue({ code: 'G1', name: 'NORTE' } as Group);
    await expect(service.update('G1', { name: 'N'.repeat(5000) })).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.update('G1', { name: 'SUR' })).resolves.toEqual({ code: 'G1', name: 'SUR' });
  });
  it('sin código o sin nombre no se crea', async () => {
    const { service } = build();
    await expect(service.create({ code: 'G1' })).rejects.toThrow('Falta el código o el nombre del grupo');
  });
});
