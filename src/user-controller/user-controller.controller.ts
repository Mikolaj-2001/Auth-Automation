import {
    Controller, Post,
    Body,
    UnauthorizedException,
    HttpException,
    Res,
    Get,
    Render,
    Req,
    UseGuards,
    Query,
    Param,
    Delete,
} from '@nestjs/common';
import { UserServiceService } from '../user-service/user-service.service';
import { UserLoggingIn } from '../userDto/userLogIn.dto';
import { UserNewLoginDTO, PersonalIDService } from '../userDto/userRegistered.dto';
import { AuthCreateDto } from '../authDto/authCreate.dto';
import { AuthGuard } from '../authentication/auth-guard/auth-guard';
import { AuthServiceService } from '../authentication/auth-service/auth-service.service';
import { AuthConfigMiddleware } from '../auth-config-middelware/auth-config';
import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { LeakServiceGuard } from '../authLeakDetection/leak-service.guard';

interface AuthRequest extends Request {//tutaj definiujemy rozszerzony typ żądania, który może zawierać dodatkowe informacje o użytkowniku
    user?: any;
}

type RegistrationBody = UserNewLoginDTO & { confirmPassword?: string };//to typ ciała żądania rejestracji użytkownika, który zawiera wszystkie pola UserNewLogin oraz opcjonalne confirmPassword

@Controller('user')
export class UserControllerController {
    constructor(
        private readonly userService: UserServiceService,
        private readonly authService: AuthServiceService,
        private readonly personalIDService: PersonalIDService,
    ) { }

    private errorStatus(error: unknown): number {
        return error instanceof HttpException ? error.getStatus() : 500;
    }

    private errorMessage(error: unknown, fallback: string): string {
        return error instanceof Error && error.message ? error.message : fallback;
    }

    @Post('register')
    @UseGuards(LeakServiceGuard)
    async newRegistering(@Body() body: RegistrationBody, @Req() req: Request, @Res() res: Response) {
        const { confirmPassword, password, userName, Surname, email, PersonalID } = body;
        // The password is never sent back to the view
        const formUser = { userName, Surname, email, PersonalID };
        try {//confirmaPassword to potwierdzenie hasła użytkownika w sensie weryfikacji, że użytkownik wpisał je poprawnie
            console.log(req.body)
            if (password !== confirmPassword) {
                return res.status(400).render('PageView/userRegisteringForm', {
                    user: formUser,
                    error: 'Passwords do not match.',
                });
            }
            const personalID = Number(PersonalID);
            if (isNaN(personalID) || !Number.isInteger(personalID) || !/^\d{11}$/.test(String(PersonalID))) {
                return res.status(400).render('PageView/userRegisteringForm', {
                    user: formUser,
                    error: 'Personal ID must be a valid number.',
                });
            }

            this.personalIDService.registerPersonalID(personalID);
            const authDTO = {
                knownIpHashes: [],
                lastLoginIp: '',
                lastLoginDate: new Date(),
                userAuthID: 0,//tu powinien być ID autoryzacji użytkownika, które zostanie przypisane po rejestracji w systemie auth
                Name: userName,
                Surname: Surname,
                email,
                userRefID: new Types.ObjectId().toString(),
                userId: new Types.ObjectId(),
            };

            const newUser = await this.userService.createUser(
                { userName, Surname, email, PersonalID: personalID, password },
                authDTO,
            );
            console.log('New user created:', newUser, 'Auth DTO:', authDTO);
            if (!newUser) {
                throw new UnauthorizedException('Registration failed');
            }
            res.set('Cache-Control', 'no-store');//to oznacza, że przeglądarka nie powinna przechowywać w pamięci podręcznej tej strony
            return res.render('PageView/authIDView', {//tu wyświetlamy formularz logowania z Auth ID po zakończeniu rejestracji
                registrationAuthID: newUser.userAuthID,
            });
        }
        catch (error) {
            return res.status(this.errorStatus(error)).render('PageView/userRegisteringForm', {
                user: formUser,
                error: this.errorMessage(error, 'Registration failed.'),
            });
        }
    }

    @Get('auth-id')
    @UseGuards(AuthConfigMiddleware, AuthGuard)
    async getAuthID(@Req() req: AuthRequest, @Res() res: Response) {
        const authenticatedUser = req.user;
        if (!authenticatedUser?.id) {
            throw new UnauthorizedException('User not authenticated');
        }

        const authData = await this.authService.findAuthByUserRefID(authenticatedUser.userRefID);
        if (!authData) {
            throw new UnauthorizedException('Auth data not found');
        }

        return res.json({
            success: true,
            userAuthID: authData.userAuthID,
            email: (authData as any).getDecryptedEmail(),
            Name: (authData as any).getDecryptedName(),
            Surname: (authData as any).getDecryptedSurname(),
            lastLoginIp: authData.lastLoginIp,//tu dodajemy te informacje o ostatnim logowaniu użytkownika ponieważ mogą być potrzebne w interfejsie użytkownika
            lastLoginDate: authData.lastLoginDate,
        });
    }

    @Get('last-personal-id')
    async getLastPersonalID() {
        const user = await this.userService.schemaPersonalID();
        const lastPersonalID = user ? user.getDecryptedPersonalID() : null;
        return {
            success: lastPersonalID !== null,
            lastPersonalID: lastPersonalID,
            message: lastPersonalID !== null ? 'Personal ID retrieved successfully' : 'No Personal ID found',
        };
    }

    @Get('register')
    @Render('PageView/userRegisteringForm')
    async showRegistrationForm() {
        return {
            user: {
                userName: '',
                Surname: '',
                email: '',
                PersonalID: ''
            }
        };
    }

    @Get('login')
    @Render('PageView/userLogIn')
    async showLoginForm() {
        return {
            user: {
                email: ''
            }
        };
    }

    @Post('login')
    @UseGuards(LeakServiceGuard)
    async loginUser(
        @Body() userLoggingIn: UserLoggingIn,
        @Req() req: Request,
        @Res() res: Response,
    ) {
        const formUser = { email: userLoggingIn.email, userAuthID: userLoggingIn.userAuthID, password: userLoggingIn.password };
        try {
            console.log('Attempting to log in user:', userLoggingIn.email);
            const user = await this.authService.validateCredentials(
                userLoggingIn.email,
                userLoggingIn.password,
            );
            const authData = await this.authService.findUserByAuthIDAndEmail(
                Number(userLoggingIn.userAuthID), userLoggingIn.email);
            const belongsToUser = authData
                && user.userRefID.split('@')[0] === String(authData._id);
            if (!authData || !belongsToUser) {
                return res.status(401).render('PageView/userLogIn', {
                    user: formUser,
                    error: 'Invalid email, auth ID or password.',
                });
            }

            await this.authService.generateJwtToken(userLoggingIn.email, res, req);
            await this.authService.updateLoginIp(user.userRefID, req);

            const userObj = user.toObject();
            const authObj = authData.toObject();

            return res.render('PageView/userAuthTemplate', {
                user: {
                    ...userObj,
                    userId: user._id,
                    email: userLoggingIn.email,
                    userAuthID: authObj.userAuthID,
                },
                auth: authObj,
                ipInfo: {
                    lastLoginIp: authObj.lastLoginIp,
                    ipHash: authObj.knownIpHashes?.[0]?.split('|')[0] || 'N/A',//N/A oznacza brak dostępnych informacji o IP
                },
                email: userLoggingIn.email,
                _id: user._id,
            });
        }
        catch (error) {
            return res.status(this.errorStatus(error)).render('PageView/userLogIn', {
                user: formUser,
                error: this.errorMessage(error, 'Login failed.'),
            });
        }
    }

    @Post('logout')
    async logout(@Res() res: Response) {
        try {
            const cookieOptions = {
                httpOnly: true,
                secure: process.env.NODE_ENV === 'production',
                sameSite: 'strict' as const,
                path: '/',
            };
            res.clearCookie('jwt', cookieOptions);
            return res.status(200).json({ message: 'Logged out successfully' });
        } catch (error) {
            const errorMessage =
                error instanceof Error ? error.message : String(error);
            console.error('❌ Błąd podczas wylogowania:', errorMessage);
            throw new Error(`Logout failed: ${errorMessage}`);
        }
    }

    @Post('delete/:id')
    @UseGuards(AuthConfigMiddleware, LeakServiceGuard, AuthGuard)
    async deleteUser(
        @Param('id')
        id: string,
        @Res() res: Response,
        @Req() req: AuthRequest,
    ) {
        const authenticatedUser = req.user;
        // The token payload contains the user's database id (see AuthServiceService.generateJwtToken)
        if (!authenticatedUser?.id || authenticatedUser.id.toString() !== id) {
            throw new UnauthorizedException('You are not authorized to delete this user.');
        }
        const authData = await this.authService.findAuthByUserRefID(authenticatedUser.userRefID);
        if (!authData || String(authData.userId) !== String(authenticatedUser.id)) {
            throw new UnauthorizedException('Auth data of this user was not found.');
        }

        await this.authService.deleteUser(
            authData.userId,
            { userAuthID: authData.userAuthID, userRefID: authData.userRefID, userId: authData.userId },
        );
        return res.redirect(303, '/user/register');
    }
}
