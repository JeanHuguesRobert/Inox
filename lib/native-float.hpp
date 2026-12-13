// #5/#42, GPT-6.2 under JHR. Float Cells keep their binary32 payload.
// Format the promoted binary64 value, matching JS Number's decimal notation.
#pragma once
#include <charconv>
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <cstring>

namespace inox_native {
inline bool float_text(float value, char (&out)[64]) {
    if (std::isnan(value)) { std::strcpy(out,"NaN"); return true; }
    if (std::isinf(value)) { std::strcpy(out,value<0?"-Infinity":"Infinity"); return true; }
    if (value==0) { std::strcpy(out,"0"); return true; }
    char scientific[32];
    auto r=std::to_chars(scientific,scientific+sizeof(scientific)-1,
                         static_cast<double>(value),std::chars_format::scientific);
    if(r.ec!=std::errc{})return false;
    *r.ptr=0;
    char* e=std::strchr(scientific,'e');
    if(!e)return false;
    int exponent=std::atoi(e+1);
    char digits[24]; int n=0;
    char* p=scientific;
    char* dest=out;
    if(*p=='-'){*dest++='-';++p;}
    while(p<e){if(*p!='.')digits[n++]=*p;++p;}
    // ECMAScript displays fixed notation for decimal exponents -6..20.
    if(exponent>=-6 && exponent<21){
        int point=exponent+1;
        if(point<=0){
            *dest++='0';*dest++='.';
            for(int i=0;i< -point;i++)*dest++='0';
            for(int i=0;i<n;i++)*dest++=digits[i];
        }else{
            for(int i=0;i<point;i++)*dest++=i<n?digits[i]:'0';
            if(point<n){*dest++='.';for(int i=point;i<n;i++)*dest++=digits[i];}
        }
    }else{
        *dest++=digits[0];
        if(n>1){*dest++='.';for(int i=1;i<n;i++)*dest++=digits[i];}
        *dest++='e';
        *dest++=exponent<0?'-':'+';
        auto exp=std::to_chars(dest,out+63,exponent<0?-exponent:exponent);
        if(exp.ec!=std::errc{})return false;
        dest=exp.ptr;
    }
    *dest=0;return true;
}

// JS Math.floor followed by the VM's signed 32-bit value-word conversion.
inline std::int32_t float_integer(float value) {
    if(!std::isfinite(value))return 0;
    double v=std::fmod(std::floor(static_cast<double>(value)),4294967296.0);
    if(v<0)v+=4294967296.0;
    if(v>=2147483648.0)v-=4294967296.0;
    return static_cast<std::int32_t>(v);
}

// parseFloat decimal-prefix grammar (ASCII whitespace in this profile).
// Reject C strtod extensions such as hexadecimal or lowercase infinity.
// Double first, then binary32, matching the reference's conversion path.
inline float parse_float(const char* text) {
    const char* p=text;
    while(*p && std::strchr(" \t\n\r\v\f",*p))++p;
    const char* start=p;
    if(*p=='+'||*p=='-')++p;
    if(std::strncmp(p,"Infinity",8)==0)return *start=='-'?-INFINITY:INFINITY;
    const char* first=p;
    while(*p>='0'&&*p<='9')++p;
    bool digits=p!=first;
    if(*p=='.'){
        ++p;first=p;
        while(*p>='0'&&*p<='9')++p;
        digits=digits||p!=first;
    }
    if(!digits)return NAN;
    // A hexadecimal prefix must be parsed as decimal zero.
    // strtod otherwise accepts the same decimal prefix and incomplete exponents.
    const char* unsigned_start=start+(*start=='+'||*start=='-');
    if(unsigned_start[0]=='0'&&(unsigned_start[1]=='x'||unsigned_start[1]=='X'))
        return *start=='-'?-0.0f:0.0f;
    return static_cast<float>(std::strtod(start,nullptr));
}
}
