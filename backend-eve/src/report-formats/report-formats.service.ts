import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ReportFormat } from './report-format.entity.js';
import { cleanReportFormat } from './report-format-input.js';

const MAX_FORMATS = 200;

@Injectable()
export class ReportFormatsService {
  constructor(
    @InjectRepository(ReportFormat)
    private readonly formatsRepository: Repository<ReportFormat>,
  ) {}

  findAll(): Promise<ReportFormat[]> {
    return this.formatsRepository.find({ order: { name: 'ASC' } });
  }

  async create(body: unknown, createdBy: string): Promise<ReportFormat> {
    const data = cleanReportFormat(body);
    const existing = await this.formatsRepository.find();
    if (existing.length >= MAX_FORMATS)
      throw new BadRequestException(
        `Ya hay ${MAX_FORMATS} formatos guardados — borra alguno antes de crear otro`,
      );
    if (
      existing.some((f) => f.name.toLowerCase() === data.name.toLowerCase())
    ) {
      throw new BadRequestException(
        `Ya existe un formato llamado "${data.name}"`,
      );
    }
    return this.formatsRepository.save(
      this.formatsRepository.create({ ...data, createdBy }),
    );
  }

  // Lo borra quien lo creó, o un Admin
  async remove(
    id: number,
    user: { username: string; role: string },
  ): Promise<{ deleted: true }> {
    const format = await this.formatsRepository.findOneBy({ id });
    if (!format) throw new NotFoundException('Ese formato ya no existe');
    if (user.role !== 'admin' && format.createdBy !== user.username) {
      throw new ForbiddenException(
        'Solo quien creó el formato (o un Admin) puede borrarlo',
      );
    }
    await this.formatsRepository.delete({ id });
    return { deleted: true };
  }
}
