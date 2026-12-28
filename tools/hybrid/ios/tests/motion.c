#include "../App/Motion.h"
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <time.h>
static unsigned char frame[240][352];
static GlintTrack s;
static GlintMotion sample(double t) { return glint_step(&s, &frame[0][0], 320, 240, 352, t); }
static void draw(int tile) {
    memset(frame,20,sizeof frame);
    for(int y=72;y<96;y++) memset(frame[y]+32*tile,210,32);
}
int main(void) {
    assert(glint_recent(2, 2.25, 1.99, .25));
    assert(!glint_recent(2, 2.26, 1.99, .25));
    assert(!glint_recent(2, 2.01, 2, .25));
    assert(!glint_recent(2, 2.01, 2.005, .25));
    assert(!glint_recent(2, 1.99, 1, .25));
    assert(!glint_recent(NAN, 2, 1, .25));
    assert(!glint_recent(2, NAN, 1, .25));
    assert(!glint_step(&s,NULL,320,240,352,1).fresh);
    assert(!glint_step(&s,&frame[0][0],320,240,300,1).fresh);
    assert(!sample(NAN).fresh);
    assert(!sample(1).detected);
    memset(frame,100,sizeof frame);
    assert(sample(1.05).changed == 0);
    assert(!sample(1.05).fresh && !sample(.2).fresh);
    draw(1);
    assert(!sample(2).detected);
    draw(2);
    GlintMotion a=sample(2.05);
    assert(a.detected && a.changed==2 && a.x>.22 && a.x<.251 && fabs(a.y-.35)<.0001);
    draw(3);
    a=sample(2.10);
    assert(a.predicted_x>a.x && a.predicted_x<=1);
    draw(2);
    a=sample(2.15);
    assert(a.predicted_x<a.x);
    // A disappearing target must not leave a prediction on a blank frame.
    memset(frame,20,sizeof frame);
    a=sample(2.16);
    assert(a.fresh && a.changed == 1 && !a.detected && !s.has_position);
    draw(8);
    a=sample(2.17);
    assert(a.detected && a.x > .80 && a.x == a.predicted_x);
    draw(4);
    a=glint_step(&s,&frame[0][0],160,240,352,2.18);
    assert(a.fresh && !a.detected && !s.has_position);
    assert(!sample(2.2).detected);
    for (int i=0;i<240;i++) memset(frame[i],i<120?0:255,320);
    assert(!sample(2.3).detected);
    for(int i=0;i<900;i++) {
        for (int k=0;k<200;k++) frame[rand()%240][rand()%320]=(unsigned char)rand();
        a=sample(3+.05*i);
        assert(a.fresh && a.changed>=0 && a.changed<=100);
        assert(a.predicted_x>=0 && a.predicted_x<=1 && a.predicted_y>=0 && a.predicted_y<=1);
    }
    clock_t start=clock();
    for (int i=0;i<20000;i++) {
        frame[3][4]^=255;
        a=sample(60+.05*i);
        assert(a.fresh);
    }
    printf("motion checks OK, 20000 quiet frames %.3f us per kernel call on this host\n",
           1e6*(clock()-start)/CLOCKS_PER_SEC/20000.);
    return 0;
}
