import { CanActivate, ExecutionContext, Injectable, NestMiddleware, UnauthorizedException } from '@nestjs/common';
import { Request, Response, NextFunction } from 'express';
import { AuthGuard } from '../authentication/auth-guard/auth-guard';
import { AuthServiceService } from '../authentication/auth-service/auth-service.service';

@Injectable()
export class AuthConfigMiddleware implements NestMiddleware, CanActivate {
    constructor(
        private readonly authGuard: AuthGuard,
        private readonly authService: AuthServiceService
    ) { }
    // Pozwala używać tej klasy w @UseGuards: wpuszcza tylko żądania, którym middleware przypisało req.user
    canActivate(context: ExecutionContext): boolean {
        const request = context.switchToHttp().getRequest();
        if (!request.user) {
            throw new UnauthorizedException('Authentication required');
        }
        return true;
    }
    use(req: any, res: any, next: (error?: any) => void) {
        this.determineTokenRequest(req, res, next).catch(next);
    }//tutaj używamy metody use,aby przechwycić żądania i sprawdzić obecność tokena przed dalszym przetwarzaniem

    async determineTokenRequest(req: Request, res: Response, next: NextFunction) {
        const tokendetection = req.cookies?.jwt;

        if (tokendetection) {
            try {
                console.log('Token detected on the route ' + req.originalUrl)//originalUrl to właściwa ścieżka żądania,gdzie wykryto token
                const verifiedToken = await this.authService.verifyToken(tokendetection);

                const ipAddresses = await this.authService.getIPAddressesTK(req);
                // Fallback: ipAddresses[0] -> req.ip -> req.socket?.remoteAddress -> 127.0.0.1
                let trueClientIp = ipAddresses[0] || req.ip || req.socket?.remoteAddress || '127.0.0.1';
                
                // Wyczyść IPv6 wrapper jeśli to ::ffff:xxx.xxx.xxx.xxx
                if (typeof trueClientIp === 'string' && trueClientIp.startsWith('::ffff:')) {
                    trueClientIp = trueClientIp.substring(7);
                }

                if (!trueClientIp || typeof verifiedToken.ip !== 'string') {
                    throw new UnauthorizedException('IP address mismatch');
                }
                const partitionIp = verifiedToken.ip.split('|');
                const [ipHash, accurateTimeStamp] = partitionIp;

                if (partitionIp.length !== 2 || !ipHash || !accurateTimeStamp) {
                    throw new UnauthorizedException('Invalid IP format in token');
                }

                const currentIpHash = this.authService.hashIp(trueClientIp);
                if (currentIpHash !== ipHash) {
                    res.clearCookie('jwt');
                    throw new UnauthorizedException('IP address mismatch');
                }
                await this.authGuard.validateUserThroughToken(tokendetection, verifiedToken.id);
                Object.assign(req, { user: verifiedToken });//tutaj przypisujemy zweryfikowany token do obiektu żądania jako właściwość 'user'
                console.log('Verified token assigned to request object.Access granted.');
                next();
            }
            catch (error) {
                console.error('Error during token validation:' + req.originalUrl, { error });
                throw new UnauthorizedException('Invalid token');
            }

        }
        else {
            console.log('No token detected on the route ' + req.originalUrl);
            next();
        }
    }
}
