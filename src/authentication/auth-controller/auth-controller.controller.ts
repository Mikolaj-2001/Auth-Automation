import { Controller, Post, Body, Param, Get, Render, Query, UseGuards, Req, Delete, Res } from '@nestjs/common';
import { AuthServiceService } from '../auth-service/auth-service.service';
import { AuthCreateDto } from '../../authDto/authCreate.dto';
import { AuthUpdateDto } from '../../authDto/authUpdate.dto';
import { AuthConfigMiddleware } from '../../auth-config-middelware/auth-config';
import { UserServiceService } from '../../user-service/user-service.service';
import { ObjectId, Types } from 'mongoose';
import { IsMongoId, IsNumber, IsString } from 'class-validator';
import { PickType } from '@nestjs/mapped-types';
import { DataAuth } from '../../authData-schema/dataAuth.schema';
import { LeakServiceGuard } from '../../authLeakDetection/leak-service.guard';
import { UnauthorizedException } from '@nestjs/common';

@Controller('auth-controller')
export class AuthControllerController { }

export class deleteSelectionDTO extends PickType(DataAuth, ['userAuthID', 'userRefID', 'userId'] as const) {//tutaj definiujemy DTO do usuwania selekcji na podstawie userAuthID i userId jako kluczowych identyfikatorów
    @IsString({ message: 'Invalid userRefID' })
    readonly userRefID!: string;// The ID of the document to be deleted
    @IsNumber({}, { message: 'Invalid userAuthID' })
    readonly userAuthID!: number;// The ID of the user associated with the auth document
    @IsMongoId({ message: 'Invalid userID' })
    readonly userId!: DataAuth['userId'];// The ID of the user associated with the auth document
}

@Controller('auth/user')
@UseGuards(AuthConfigMiddleware, LeakServiceGuard)
export class AuthController {
    constructor(private readonly authService: AuthServiceService,
        private readonly userService: UserServiceService,
    ) { }

    @Get('user')
    @Render('user')
    async getUser(@Query('userRefID') userRefID?: string, @Query('email') email?: string) {
        const users = await this.userService.findAllUsers(userRefID, email);
        const user = userRefID ? await this.userService.findUserByRefId(userRefID) : null;

        let existingAuth = null;
        if (userRefID) {
            existingAuth = await this.authService.findAuthByUserRefID(userRefID);
        }

        const createAuthModel: AuthCreateDto = {
            knownIpHashes: existingAuth?.knownIpHashes ?? [],
            lastLoginIp: existingAuth?.lastLoginIp ?? '',
            lastLoginDate: existingAuth?.lastLoginDate ?? new Date(),
            userID: existingAuth?.userId?.toString() ?? new Types.ObjectId().toString(),
            userAuthID: existingAuth?.userAuthID ?? await this.userService.generateUserAuthID(),
            Name: user?.userName ?? '',
            Surname: user?.Surname ?? '',
            email: email ?? '',
            userRefID: userRefID ?? '',
            encryptionKey: existingAuth?.encryptionKey ?? '',
        };

        const authorisation = user && email && !existingAuth
            ? await this.authService.createAuth(createAuthModel)
            : existingAuth;
        return {
            users,
            user,
            createAuthModel,
            authorisation,
            ipInfo: {
                lastLoginIp: existingAuth?.lastLoginIp ?? null,
                lastLoginDate: existingAuth?.lastLoginDate ?? null,
                knownIpCount: existingAuth?.knownIpHashes?.length ?? 0,
                ipHistory: existingAuth?.knownIpHashes ?? [],
            },
        };
    }

    @Get('ip-info')
    @UseGuards(AuthConfigMiddleware)
    async getIpInfo(@Req() req: { user: { userRefID: string } }) {
        const auth = await this.authService.findAuthByUserRefID(req.user.userRefID);
        if (!auth) {
            throw new UnauthorizedException('You are unauthorized to view this IP info.');
        }
        return {
            ipInfo: {
                lastLoginIp: auth?.lastLoginIp ?? null,
                lastLoginDate: auth?.lastLoginDate ?? null,
                knownIpCount: auth?.knownIpHashes?.length ?? 0,
                ipHistory: auth?.knownIpHashes ?? [],
            }
        };
    }

    @Get('userAuthTemplateCongregate/:id')
    @UseGuards(AuthConfigMiddleware)
    @Render('PageView/AuthTemplateCongregate')
    async getUserAuthTemplate(
        @Param('id') userRefID: string,
    ) {
        const auth = userRefID ? await this.authService.findAuthByUserRefID(userRefID) : null;

        if (!auth) {
            throw new UnauthorizedException('You are unauthorized to view this auth template.');
        }

        const user = await this.userService.findUserByRefId(userRefID);
        if (!user) {
            throw new UnauthorizedException('User not found.');
        }

        const dataTableView = {
            _id: user?._id ?? '',
            userName: (auth as any)?.getDecryptedName?.() ?? '',
            email: (auth as any)?.getDecryptedEmail?.() ?? '',
            userRefID: user?.userRefID ?? '',
            userAuthID: auth?.userAuthID ?? '',
            lastLoginIp: auth?.lastLoginIp ?? '',
            lastLoginDate: auth?.lastLoginDate ?? '',
        }

        return {
            dataTableView,
            auth,
            user: {
                ...user.toObject(),//tutaj konwertujemy dokument Mongoose na zwykły obiekt, aby móc dodać dodatkowe pola jak email i userName
                email: (auth as any)?.getDecryptedEmail?.() ?? '',
                userName: (auth as any)?.getDecryptedName?.() ?? '',
                userAuthID: auth?.userAuthID ?? '',
                _id: auth?._id ?? '',
            },
            ipInfo: {
                lastLoginIp: auth?.lastLoginIp ?? null,
                lastLoginDate: auth?.lastLoginDate ?? null,
                knownIpCount: auth?.knownIpHashes?.length ?? 0,
            }
        };
    }

    @Get('userAuthTemplate/:id')
    @UseGuards(AuthConfigMiddleware)
    @Render('PageView/userAuthTemplate')
    async getUserAuthTemplateSingle(
        @Param('id') userRefID: string,
    ) {
        const auth = await this.authService.findAuthByUserRefID(userRefID);

        if (!auth) {
            throw new UnauthorizedException('You are unauthorized to view this auth template.');
        }

        const user = await this.userService.findUserByRefId(userRefID);
        if (!user) {
            throw new UnauthorizedException('User not found.');
        }

        return {
            auth,
            user: {
                ...user.toObject(),
                email: (auth as any)?.getDecryptedEmail?.() ?? '',
                userName: (auth as any)?.getDecryptedName?.() ?? '',
                userAuthID: auth?.userAuthID ?? '',
                userId: (user as any)?._id ?? '',
                _id: auth?._id ?? '',
            },
            ipInfo: {
                lastLoginIp: auth?.lastLoginIp ?? null,
                lastLoginDate: auth?.lastLoginDate ?? null,
                knownIpCount: auth?.knownIpHashes?.length ?? 0,
            }
        };
    }

    @Post('update/:id')
    @UseGuards(AuthConfigMiddleware)
    @Render('PageView/AuthTemplateCongregate')
    async updateAuth(
        @Param('id') id: string,
        @Body() updateDto: AuthUpdateDto,
        @Req() req: any,
    ) {
        // Rekord DataAuth zalogowanego użytkownika; id z adresu musi być jego _id
        const ownAuth = await this.authService.findAuthByUserRefID(id);

        if (!ownAuth || String(ownAuth.userRefID) !== id) {
            throw new UnauthorizedException('You are not authorized to update this auth.');
        }

        if (updateDto.userRefID !== undefined && String(updateDto.userRefID) !== ownAuth.userRefID) {
            throw new UnauthorizedException('Invalid userRefID.');
        }

        const updatedAuth = await this.authService.updateAuth(id, updateDto);
        if (!updatedAuth) {
            return { message: 'Update failed.' };
        }

        return {
            message: 'Update successful.',
            updatedAuth,
            user: req.user,
        };
    }

    @Post('delete/:id')
    @UseGuards(AuthConfigMiddleware)
    @Render('PageView/AuthTemplateCongregate')
    async deleteAuth(
        @Param('id') id: string,
        @Body() deleteSelectionDTO: deleteSelectionDTO,
        @Req() req: any,
    ) {
        // Rekord DataAuth zalogowanego użytkownika, z którym porównujemy dane z body
        const ownAuth = await this.authService.findAuthByUserRefID(req.user.userRefID);
        const ownID = await this.authService.findAuthByUserID(req.user.id);

        if (!ownAuth || req.user.userRefID !== id || !ownID || String(ownAuth._id) !== String(ownID._id)) {
            throw new UnauthorizedException('You are not authorized to delete this auth.');
        }

        // Dane z deleteSelectionDTO muszą wskazywać dokładnie na rekord tego użytkownika
        if (
            Number(deleteSelectionDTO.userAuthID) !== ownAuth.userAuthID ||
            String(deleteSelectionDTO.userRefID) !== req.user.userRefID ||
            String(deleteSelectionDTO.userId) !== req.user.id
        ) {
            throw new UnauthorizedException('The selection does not match your auth data.');
        }

        const userToDelete = await this.authService.deleteUser(
            ownID.userId,
            {
                userRefID: ownAuth.userRefID,
                userAuthID: ownAuth.userAuthID,
                userId: ownID.userId,
            },
        );
        return {
            message: 'Deletion successful.',

            userToDelete,
            user: req.user,
        };
    }

    @Post('create')
    async createAuth(
        @Body() createDto: AuthCreateDto,
        @Req() req: any,
    ): Promise<any> {
        const createdAuth = req.user && await this.authService.createAuth(createDto);
        return {
            message: 'Creation successful.',
            createdAuth,
        };
    }
}