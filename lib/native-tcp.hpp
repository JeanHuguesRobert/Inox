// Linux native TCP transport. Bounded ownership table, monotone handles.
// All sockets are nonblocking and close-on-exec; only loopback listeners
// are exposed by this initial profile. No VM calls or scheduler here.
#pragma once
#include "native-host-events.hpp"
#include <sys/socket.h>
#include <netinet/in.h>
#include <cstring>

namespace inox_native {
template<std::size_t Capacity = 64>
class TcpSockets {
    static_assert(Capacity > 0);
public:
    using Id = std::int32_t;
    static constexpr int error = -1, again = -2, invalid_text = -3;
    static constexpr int chunk_size = 4096;
    TcpSockets() = default;
    TcpSockets(const TcpSockets&) = delete;
    TcpSockets& operator=(const TcpSockets&) = delete;
    ~TcpSockets(){ for(auto& s:slots_)if(s.id)::close(s.fd); }
    Id listen_local(int port) {
        if(port<0 || port>65535)return error;
        Slot* s=allocate();
        if(!s)return error;
        int fd=::socket(AF_INET,SOCK_STREAM|SOCK_NONBLOCK|SOCK_CLOEXEC,0);
        if(fd<0)return error;
        int yes=1;
        sockaddr_in address{};
        address.sin_family=AF_INET;
        address.sin_addr.s_addr=htonl(INADDR_LOOPBACK);
        address.sin_port=htons(static_cast<uint16_t>(port));
        if(setsockopt(fd,SOL_SOCKET,SO_REUSEADDR,&yes,sizeof yes)<0 ||
           ::bind(fd,reinterpret_cast<sockaddr*>(&address),sizeof address)<0 ||
           ::listen(fd,32)<0){::close(fd);return error;}
        return install(*s,fd,true);
    }
    int port(Id id) {
        Slot* s=find(id);
        if(!s || !s->listener)return error;
        sockaddr_in address{};
        socklen_t len=sizeof address;
        if(getsockname(s->fd,reinterpret_cast<sockaddr*>(&address),&len)<0)return error;
        return ntohs(address.sin_port);
    }
    Id accept(Id id) {
        Slot* s=find(id);
        if(!s || !s->listener)return error;
        Slot* dest=allocate();
        if(!dest)return error;
        int fd;
        do {fd=accept4(s->fd,nullptr,nullptr,SOCK_NONBLOCK|SOCK_CLOEXEC);}
        while(fd<0 && errno==EINTR);
        if(fd<0)return status();
        return install(*dest,fd,false);
    }
    int read_text(Id id,char (&buf)[chunk_size+1]) {
        buf[0]=0;
        Slot* s=find(id);
        if(!s || s->listener)return error;
        ssize_t n;
        do { n=recv(s->fd,buf,chunk_size,0); } while(n<0 && errno==EINTR);
        if(n<0)return status();
        if(memchr(buf,0,n)){buf[0]=0;return invalid_text;}
        buf[n]=0;
        return int(n);
    }
    int write_text(Id id,const char* data) {
        Slot* s=find(id);
        if(!s || s->listener)return error;
        size_t n=strlen(data);
        if(n>chunk_size)n=chunk_size;
        ssize_t sent;
        do { sent=send(s->fd,data,n,MSG_NOSIGNAL); } while(sent<0 && errno==EINTR);
        return sent<0?status():int(sent);
    }
    template<std::size_t N>
    Id watch(Id id,int interests,HostEvents<N>& events) {
        Slot* s=find(id);
        if(!s || interests<=0 || interests>SHRT_MAX)return 0;
        return events.watch(s->fd,static_cast<short>(interests),id);
    }
    template<std::size_t N>
    bool close(Id id,HostEvents<N>& events) {
        Slot* s=find(id);
        if(!s)return false;
        // Deliver failure to any still-claimed waiter before fd reuse.
        events.invalidate_owner(id);
        ::close(s->fd);
        *s=Slot{};
        return true;
    }
private:
    struct Slot {Id id=0;int fd=-1;bool listener=false;};
    Slot slots_[Capacity]{};
    Id last_id_=0;
    Slot* find(Id id){if(id<=0)return nullptr;for(auto& s:slots_)if(s.id==id)return &s;return nullptr;}
    Slot* allocate(){if(last_id_==INT32_MAX)return nullptr;for(auto& s:slots_)if(!s.id)return &s;return nullptr;}
    Id install(Slot& s,int fd,bool listener){s={++last_id_,fd,listener};return s.id;}
    static int status(){return errno==EAGAIN || errno==EWOULDBLOCK?again:error;}
};
}
