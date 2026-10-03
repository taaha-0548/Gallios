import { Body, Controller, Get, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { Protected } from '../auth/protected.decorator';
import { StaffJwtAuthGuard } from '../staff-auth/staff-jwt-auth.guard';
import type { StaffIdentity } from '../staff-auth/staff-auth.service';
import { ApplicationsService } from './applications.service';
import { CreateApplicationDto, UpdateApplicationDto } from './dto/create-application.dto';

@ApiTags('Applications')
@Controller('v1/applications')
@Protected()
@UseGuards(StaffJwtAuthGuard)
@ApiBearerAuth('JWT-auth')
@ApiHeader({ name: 'x-staff-token', required: true, description: 'Staff JWT from POST /v1/staff-auth/login' })
export class ApplicationsController {
  constructor(private readonly applications: ApplicationsService) {}

  @Post()
  @ApiOperation({
    summary: 'Create an application',
    description:
      'Captures a loan application for one of the four products (`bnpl`, `car_loan`, `home_loan`, `sme_lending`). ' +
      'The product decides which details the payload must carry; a missing one is a 400 naming the fields.',
  })
  @ApiCreatedResponse({ description: 'The stored application, with its APP-YYYY-NNNNN reference' })
  @ApiResponse({ status: 400, description: '`INVALID_REQUEST`: a field is invalid, or the product details are incomplete' })
  create(@Body() body: CreateApplicationDto, @Req() req: Request & { staffUser: StaffIdentity }) {
    return this.applications.create(body, req.staffUser);
  }

  @Get()
  @ApiOperation({ summary: 'List applications, newest first' })
  @ApiOkResponse({ description: 'Up to 500 applications' })
  list() {
    return this.applications.list();
  }

  @Get(':idOrReference')
  @ApiOperation({ summary: 'One application, by id or APP-YYYY-NNNNN reference' })
  @ApiResponse({ status: 404, description: '`APPLICATION_NOT_FOUND`' })
  get(@Param('idOrReference') idOrReference: string) {
    return this.applications.get(idOrReference);
  }

  @Patch(':idOrReference')
  @ApiOperation({ summary: 'Update an application status or assignee' })
  @ApiResponse({ status: 404, description: '`APPLICATION_NOT_FOUND`' })
  update(@Param('idOrReference') idOrReference: string, @Body() body: UpdateApplicationDto) {
    return this.applications.update(idOrReference, body);
  }
}
