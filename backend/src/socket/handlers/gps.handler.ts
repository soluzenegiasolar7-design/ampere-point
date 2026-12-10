import { Server, Socket } from 'socket.io'
import { TRACK_ALL, trackUnitRoom, emitTracking } from '../io'

export function registerGpsHandlers(io: Server, socket: Socket) {
  const userId = socket.data.userId
  const role = socket.data.role

  // Gestores entram na sala de rastreamento
  if (role === 'ADMIN' || (role === 'MANAGER' && !socket.data.unit)) socket.join(TRACK_ALL)
  else if (role === 'MANAGER') socket.join(trackUnitRoom(socket.data.unit))

  // Só repassa a posição ao vivo para o mapa do gestor. A gravação no banco é feita
  // pelo POST /api/gps-logs/bulk (o app sempre enfileira e sincroniza cada ponto),
  // então gravar aqui também duplicava todos os pontos.
  socket.on('gps:update', (data: { latitude: number; longitude: number; accuracy?: number; speed?: number }) => {
    emitTracking(userId, 'gps:user_location', { userId, ...data, timestamp: new Date() })
  })
}
