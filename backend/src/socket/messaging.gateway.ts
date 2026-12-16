import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { FacebookService } from '../messaging/facebook.service';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class MessagingGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(private facebookService: FacebookService) { }

  handleConnection(client: Socket) {
    const token =
      (client.handshake.auth?.token as string) ||
      (client.handshake.query?.token as string) ||
      (client.handshake.headers?.authorization?.replace(/^Bearer\s+/i, '') as string);

    if (token) {
      try {
        const secret = process.env.JWT_SECRET || 'fallback_secret';
        const decoded: any = jwt.verify(token, secret);
        if (decoded?.store_id && decoded?.role?.toLowerCase() !== 'superadmin') {
          const room = `store:${decoded.store_id}`;
          client.join(room);
          (client as any).storeId = decoded.store_id;
          console.log(`Client connected: ${client.id} -> joined ${room}`);
          return;
        }
      } catch (e: any) {
        console.warn(`Socket ${client.id} JWT verification failed: ${e.message}`);
      }
    }
    console.log(`Client connected: ${client.id} (no store room)`);
  }

  handleDisconnect(client: Socket) {
    console.log(`Client disconnected: ${client.id}`);
  }

  emitToStore(storeId: string | null | undefined, event: string, payload: any) {
    if (storeId) {
      this.server.to(`store:${storeId}`).emit(event, payload);
    } else {
      this.server.emit(event, payload);
    }
  }

  @SubscribeMessage('sendMessage')
  async handleMessage(@MessageBody() data: any, @ConnectedSocket() client: Socket) {
    console.log(`Received sendMessage request from client: ${client.id} for platform: ${data?.platform}`);

    // Send message to Facebook if platform is facebook
    if (data.platform === 'facebook' && data.recipientId) {
      try {
        await this.facebookService.sendMessage(data.recipientId, data.text);
        console.log('✅ Message successfully sent to Facebook customer');
      } catch (error) {
        console.error('❌ Failed to send message to Facebook:', error.message);
      }
    }

    // Broadcast message only to the client's store room
    this.emitToStore((client as any).storeId || data?.store_id, 'messageReceived', data);
  }

  // Helper to send message from backend to frontend (scoped to vendor store room)
  broadcastIncomingMessage(platform: string, message: any, storeId?: string) {
    const targetStoreId = storeId || message?.store_id || message?.storeId;
    console.log(`📤 Broadcasting message to frontend via socket.io (Platform: ${platform}, Store: ${targetStoreId || 'global'})`);
    this.emitToStore(targetStoreId, 'incomingMessage', {
      platform,
      ...message,
      conversationId: message.conversationId // Explicitly include conversation UUID
    });
  }
}
