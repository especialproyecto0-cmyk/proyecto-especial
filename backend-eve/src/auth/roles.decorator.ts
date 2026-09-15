import { SetMetadata } from '@nestjs/common';

// Este decorador nos deja escribir @Roles('admin', 'coordinator') encima de una ruta,
// para indicar qué roles pueden acceder a ella
export const Roles = (...roles: string[]) => SetMetadata('roles', roles);