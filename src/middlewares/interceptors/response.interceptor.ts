import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { ResponseMessageKey } from '../../common/decorators/response-message.decorator';
import { MESSAGES } from '../../common/constants/message.constants';

export interface Response<T> {
  statusCode: number;
  message: string;
  data: T;
}

@Injectable()
export class ResponseInterceptor<T> implements NestInterceptor<T, Response<T>> {
  constructor(private reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<Response<T>> {
    const response = context.switchToHttp().getResponse();
    const statusCode = response.statusCode || 200;

    const message =
      this.reflector.get<string>(ResponseMessageKey, context.getHandler()) ||
      MESSAGES.SUCCESS.DEFAULT;

    return next.handle().pipe(
      map((data) => {
        return {
          statusCode,
          message,
          data,
        };
      }),
    );
  }
}
